import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Pause, Download, Square, Camera, ArrowLeft, RefreshCw, Activity } from "lucide-react";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip } from "recharts";
import VideoFeed from "../components/VideoFeed";
import TwoWheelerSafetyTable from "../components/TwoWheelerSafetyTable";
import AlertBanner from "../components/AlertBanner";
import SessionReportView from "../components/SessionReportView";
import PedestrianDemographics from "../components/PedestrianDemographics";
import KpiStrip from "../components/live/KpiStrip";
import PlateWall from "../components/live/PlateWall";
import HelmetPanel from "../components/live/HelmetPanel";
import CrossingFeed from "../components/live/CrossingFeed";
import ClassBreakdown from "../components/live/ClassBreakdown";
import { Panel } from "../components/live/Panel";
import { api, wsUrlWithAuth } from "../api";
import { buildReport, downloadText, hasPlate, normalizeCounts, reportToCsv } from "../lib/data";
import { helmetSummary, platesForDisplay, progressPct, uniqueViolations } from "../lib/live";
import { saveSession } from "../lib/history";
import { runCommand, useCommand, useHotkeys } from "../hooks/useHotkeys";
import { useToast } from "../components/Toaster";

const RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECTS = 10;
const EMPTY_PEDS = { total: 0, males: 0, females: 0, children: 0, unknown: 0 };

const formatDuration = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

function HeaderButton({ onClick, disabled, title, tone = "default", children }) {
  const tones = {
    primary: "bg-sky text-white hover:bg-sky-dark border-transparent",
    default: "bg-white text-sky-dark hover:bg-sky-lightest border-sky-border",
    danger: "bg-red-50 text-red-600 hover:bg-red-100 border-red-200",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

// ── Main Page Component ───────────────────────────────────────────────────
export default function LiveAnalysis() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [frameData, setFrameData] = useState(null);
  const [fps, setFps] = useState(null);
  const [source, setSource] = useState("VIDEO");
  const [wsStatus, setWsStatus] = useState("idle");
  const [mode, setMode] = useState("video");

  const [rawCounts, setRawCounts] = useState({});
  const [plates, setPlates] = useState([]);
  const [violations, setViolations] = useState([]);
  const [activeViolationIds, setActiveViolationIds] = useState([]);
  const [twoWheelerStatuses, setTwoWheelerStatuses] = useState([]);
  const [pedestrians, setPedestrians] = useState(EMPTY_PEDS);
  const [crossings, setCrossings] = useState([]);
  const [progress, setProgress] = useState(null);

  const [videoSummary, setVideoSummary] = useState(null);
  const [videoProcessing, setVideoProcessing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [alert, setAlert] = useState(null);
  const [view, setView] = useState("auto"); // "auto" | "live" | "report"

  // Sampled once per second while running: vehicles counted and pipeline FPS
  const [history, setHistory] = useState([]);
  const lastSampleRef = useRef(0);
  const [framesReceived, setFramesReceived] = useState(0);

  const [duration, setDuration] = useState(0);
  const durationTimerRef = useRef(null);

  const wsRef = useRef(null);
  const pausedRef = useRef(false);
  const reconnectCount = useRef(0);
  const reconnectTimer = useRef(null);
  const mountedRef = useRef(true);
  const violationCountRef = useRef(0);

  const counts = useMemo(() => normalizeCounts(rawCounts), [rawCounts]);
  const isLiveSrc = source === "LIVE" || source === "WEBCAM";

  // ── Session timer ────────────────────────────────────────────────────────
  useEffect(() => {
    if (wsStatus === "open" && !paused && (videoProcessing || isLiveSrc)) {
      durationTimerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } else {
      clearInterval(durationTimerRef.current);
    }
    return () => clearInterval(durationTimerRef.current);
  }, [wsStatus, paused, videoProcessing, isLiveSrc]);

  // ── WebSocket ────────────────────────────────────────────────────────────
  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    const applyLists = (d) => {
      if (d.counts) setRawCounts(d.counts);
      if (Array.isArray(d.plates)) setPlates(d.plates);
      if (Array.isArray(d.violations)) setViolations(d.violations);
      if (Array.isArray(d.two_wheeler_statuses)) setTwoWheelerStatuses(d.two_wheeler_statuses);
      if (d.pedestrians) setPedestrians(d.pedestrians);
      if (Array.isArray(d.crossings)) setCrossings(d.crossings);
    };

    if (wsRef.current && wsRef.current.readyState < 2) wsRef.current.close();

    setWsStatus("connecting");
    const ws = new WebSocket(wsUrlWithAuth());
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) return;
      setWsStatus("open");
      reconnectCount.current = 0;
      setDuration(0);
    };

    ws.onmessage = (e) => {
      if (!mountedRef.current || pausedRef.current) return;
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (data.frame) {
        setFrameData(data.frame);
        setFramesReceived((n) => n + 1);
      }
      if (data.fps !== undefined) setFps(data.fps);
      if (data.source) setSource(String(data.source).toUpperCase());
      if (data.progress && Object.keys(data.progress).length) setProgress(data.progress);
      if (Array.isArray(data.active_violation_ids)) setActiveViolationIds(data.active_violation_ids);

      const currentMode = data.mode || "video";
      setMode(currentMode);

      const nowMs = Date.now();
      if (data.running && nowMs - lastSampleRef.current >= 1000) {
        lastSampleRef.current = nowMs;
        setHistory((prev) => [...prev.slice(-299), { t: prev.length, vehicles: data.counts?.total || 0, fps: Number(data.fps) || 0 }]);
      }

      if (currentMode === "live") {
        setVideoProcessing(false);
        setVideoSummary(null);
        applyLists(data);
        if (Array.isArray(data.violations)) {
          if (data.violations.length > violationCountRef.current) setAlert(data.violations[data.violations.length - 1]);
          violationCountRef.current = data.violations.length;
        }
      } else if (data.video_done && data.video_summary) {
        const sum = data.video_summary;
        setVideoProcessing(false);
        setVideoSummary(sum);
        applyLists({ ...sum, plates: sum.plates?.length ? sum.plates : undefined });
      } else {
        setVideoProcessing(true);
        setVideoSummary(null);
        applyLists(data);
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      setWsStatus("closed");
      if (reconnectCount.current < MAX_RECONNECTS) {
        reconnectCount.current += 1;
        reconnectTimer.current = setTimeout(connect, RECONNECT_DELAY_MS);
      }
    };

    ws.onerror = () => {
      if (mountedRef.current) setWsStatus("error");
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  // ── Actions ──────────────────────────────────────────────────────────────
  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  const resetDashboard = () => {
    setFrameData(null);
    setRawCounts({});
    setPlates([]);
    setViolations([]);
    setActiveViolationIds([]);
    setTwoWheelerStatuses([]);
    setCrossings([]);
    setProgress(null);
    setFps(null);
    setVideoSummary(null);
    setVideoProcessing(false);
    setDuration(0);
    setPedestrians(EMPTY_PEDS);
    setHistory([]);
    setFramesReceived(0);
  };

  const handleStop = async () => {
    try {
      await api.post(`/stop`);
      toast({ title: "Analysis stopped", description: "The pipeline was stopped and the dashboard cleared.", tone: "info" });
    } catch {
      toast({ title: "Could not stop the analysis", description: "The backend did not respond. Check that server.py is running.", tone: "error" });
    }
    wsRef.current?.close();
    setWsStatus("idle");
    resetDashboard();
  };

  const report = useMemo(
    () =>
      buildReport({
        counts: videoSummary?.counts || rawCounts,
        plates,
        twoWheelers: twoWheelerStatuses,
        pedestrians,
        perVehicle: videoSummary?.per_vehicle || [],
        violations,
        generatedAt: videoSummary?.generatedAt,
      }),
    [videoSummary, rawCounts, plates, twoWheelerStatuses, pedestrians, violations],
  );

  const canExport = (counts.total || 0) > 0 || plates.length > 0 || twoWheelerStatuses.length > 0;
  const handleExportCSV = () => {
    downloadText(`iris_traffic_report_${Date.now()}.csv`, reportToCsv(report));
    toast({
      title: "CSV exported",
      description: `${report.counts.total} vehicles, ${report.plates.length} plates, ${report.violations.length} violations.`,
      tone: "success",
    });
  };

  const isActive = wsStatus === "open" && !!frameData;
  const showSummary = mode === "video" && !!videoSummary && !videoProcessing;
  const isReport = view === "report" || (view === "auto" && showSummary);

  const reportView = {
    generatedAt: videoSummary?.generatedAt || new Date().toISOString(),
    vehicleCounts: videoSummary?.counts || rawCounts || {},
    humans: pedestrians,
    plates,
    twoWheelers: twoWheelerStatuses,
    perVehicle: videoSummary?.per_vehicle || [],
  };

  // ── Toasts for new violations + save each finished run once ─────────────
  const seenViolations = useRef(null);
  useEffect(() => {
    const list = uniqueViolations(violations);
    const keys = list.map((v) => `${v.track_id}|${v.role}`);
    if (seenViolations.current === null || !videoProcessing) {
      seenViolations.current = new Set([...(seenViolations.current || []), ...keys]);
      return;
    }
    list.forEach((v, i) => {
      if (seenViolations.current.has(keys[i])) return;
      seenViolations.current.add(keys[i]);
      toast({
        tone: "warning",
        title: `🚨 ${v.role} without helmet`,
        description: `Track #${v.track_id}${hasPlate(v.plate) ? ` · ${v.plate}` : " · plate not read yet"}`,
        duration: 6000,
      });
    });
  }, [violations, videoProcessing, toast]);

  const savedRunRef = useRef(false);
  useEffect(() => {
    if (videoProcessing) savedRunRef.current = false;
  }, [videoProcessing]);
  useEffect(() => {
    if (!videoSummary || videoProcessing || savedRunRef.current) return;
    savedRunRef.current = true;
    const saved = {
      generatedAt: videoSummary.generatedAt || new Date().toISOString(),
      vehicleCounts: videoSummary.counts || {},
      humans: videoSummary.pedestrians || {},
      plates: videoSummary.plates || [],
      twoWheelers: videoSummary.two_wheeler_statuses || [],
      perVehicle: videoSummary.per_vehicle || [],
    };
    if (!saveSession(saved, { source: "video" }).saved) return;
    toast({
      tone: "success",
      title: "Video analysed",
      description: `${saved.vehicleCounts.total || 0} vehicles counted. Saved to Recent sessions in Analytics.`,
      duration: 7000,
    });
  }, [videoSummary, videoProcessing, toast]);

  // ── Keyboard shortcuts + command palette ─────────────────────────────────
  const toggleReport = () => setView((m) => (m === "report" || (m === "auto" && showSummary) ? "live" : "report"));
  useHotkeys({
    " ": () => isActive && togglePause(),
    f: () => runCommand("fullscreen"),
    s: () => runCommand("snapshot"),
    e: () => canExport && handleExportCSV(),
    r: toggleReport,
    0: () => runCommand("zoomreset"),
  });
  useCommand({
    export: () => (canExport ? handleExportCSV() : toast({ title: "Nothing to export yet", tone: "warning" })),
    pause: () => isActive && togglePause(),
    report: () => setView("report"),
    stop: () => wsStatus === "open" && handleStop(),
  });

  // ── Derived numbers ──────────────────────────────────────────────────────
  const helmets = helmetSummary(twoWheelerStatuses);
  const readPlates = platesForDisplay(plates);
  const violationCount = uniqueViolations(violations).length;
  const pct = isLiveSrc ? null : progressPct(progress);
  const violationInView = activeViolationIds.length > 0;

  const status = (() => {
    if (wsStatus === "connecting") return { dot: "bg-amber-400 animate-pulse", text: "Connecting" };
    if (wsStatus === "open" && showSummary) return { dot: "bg-emerald-500", text: "Analysis complete" };
    if (wsStatus === "open" && isActive) return { dot: "bg-emerald-500 animate-pulse", text: isLiveSrc ? "Streaming" : "Processing video" };
    if (wsStatus === "open") return { dot: "bg-sky", text: "Connected · waiting for a source" };
    if (wsStatus === "error") return { dot: "bg-red-500", text: "Connection error" };
    return { dot: "bg-slate-400", text: "Disconnected" };
  })();

  const kpis = [
    {
      label: "Vehicles counted",
      emoji: "🚗",
      value: counts.total || 0,
      sub: `${counts.car || 0} cars · ${counts.two_wheeler || 0} two-wheelers · ${counts.auto || 0} autos`,
    },
    { label: "Plates read", emoji: "🔢", value: readPlates.length, sub: `${readPlates.filter((p) => p.counted).length} on counted vehicles` },
    {
      label: "Helmet violations",
      emoji: "🚨",
      value: violationCount,
      sub: violationCount ? "Evidence below" : "None detected",
      tone: violationCount ? "alert" : "good",
    },
    {
      label: "Helmet compliance",
      emoji: "🪖",
      value: helmets.complianceRate === null ? "—" : `${helmets.complianceRate}%`,
      sub: `${helmets.checked} two-wheelers logged · ${helmets.pending} verifying`,
    },
    { label: "Pedestrians", emoji: "🚶", value: pedestrians.total || 0, sub: "Riders excluded" },
    {
      label: isLiveSrc ? "Session time" : "Video progress",
      emoji: "⏱️",
      value: isLiveSrc || pct === null ? formatDuration(duration) : `${Math.round(pct)}%`,
      sub: fps ? `${Number(fps).toFixed(1)} FPS · ${framesReceived} frames` : "Idle",
    },
  ];

  return (
    <div className="relative min-h-[calc(100vh-69px)] bg-sky-lightest px-4 py-5 sm:px-6">
      <div className="mx-auto flex max-w-screen-2xl flex-col gap-4">
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/60 px-5 py-3 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="text-xl leading-none" aria-hidden>
              🚦
            </span>
            <div>
              <h1 className="font-heading text-base font-bold text-sky-dark">Live traffic monitoring</h1>
              <p className="flex items-center gap-2 text-[11px] text-sky-dark/60">
                <span className={`h-2 w-2 rounded-full ${status.dot}`} />
                {status.text}
                <span className="text-sky-dark/30">·</span>
                <span className="font-mono">{isLiveSrc ? "Camera stream" : "Video file"}</span>
                <span className="text-sky-dark/30">·</span>
                <span className="font-mono tabular-nums">{formatDuration(duration)}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-1 flex rounded-xl border border-sky-border/60 bg-white/70 p-0.5">
              {[
                ["live", "Live view"],
                ["report", "Session report"],
              ].map(([key, label]) => {
                const on = key === "report" ? isReport : !isReport;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setView(key)}
                    className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition ${on ? "bg-sky text-white shadow-sm" : "text-sky-dark/60 hover:text-sky-dark"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <HeaderButton onClick={togglePause} disabled={!isActive} title="Pause / resume the dashboard (Space)" tone="primary">
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? "Resume" : "Pause"}
            </HeaderButton>
            <HeaderButton onClick={() => runCommand("snapshot")} disabled={!frameData} title="Save the current frame (S)">
              <Camera className="h-3.5 w-3.5" /> Snapshot
            </HeaderButton>
            <HeaderButton onClick={handleExportCSV} disabled={!canExport} title="Export session CSV (E)">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </HeaderButton>
            <HeaderButton onClick={handleStop} disabled={wsStatus !== "open"} title="Stop the analysis" tone="danger">
              <Square className="h-3.5 w-3.5" /> Stop
            </HeaderButton>
            {wsStatus !== "open" && wsStatus !== "connecting" && (
              <HeaderButton
                onClick={() => {
                  reconnectCount.current = 0;
                  connect();
                }}
                title="Reconnect to the backend"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reconnect
              </HeaderButton>
            )}
            <HeaderButton onClick={() => navigate("/")} title="Back to upload">
              <ArrowLeft className="h-3.5 w-3.5" /> Upload
            </HeaderButton>
          </div>
        </div>

        {/* ── KPIs ───────────────────────────────────────────────────────── */}
        <KpiStrip items={kpis} />

        {/* ── Main grid ──────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
          {/* Left: video + crossings + flow */}
          <div className="flex flex-col gap-4 xl:col-span-7">
            <div className="glass-card rounded-2xl bg-white/50 p-2 shadow-sm">
              <VideoFeed frameData={frameData} fps={fps} source={source} isActive={isActive} progress={progress} violationInView={violationInView} />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <CrossingFeed crossings={crossings} total={counts.total || 0} />
              <div className="flex flex-col gap-4">
                <ClassBreakdown counts={counts} />
                <Panel
                  icon={<Activity className="h-4 w-4" />}
                  title="Traffic flow"
                  subtitle="Vehicles counted over the session"
                  right={<span className="font-mono text-[10px] text-sky-dark/50">{history.length ? `${history.length}s` : "—"}</span>}
                >
                  <div className="h-24">
                    {history.length < 2 ? (
                      <div className="flex h-full items-center justify-center text-[11px] text-sky-dark/40">Chart starts when vehicles are counted</div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={history} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                          <defs>
                            <linearGradient id="flowFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#0284C7" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#0284C7" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis dataKey="t" hide />
                          <YAxis allowDecimals={false} hide />
                          <Tooltip
                            formatter={(v, name) => [v, name === "vehicles" ? "Vehicles" : "FPS"]}
                            labelFormatter={(t) => `${t}s`}
                            contentStyle={{ fontSize: 11, borderRadius: 10, borderColor: "#BAE6FD" }}
                          />
                          <Area type="stepAfter" dataKey="vehicles" stroke="#0284C7" strokeWidth={2} fill="url(#flowFill)" />
                        </AreaChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </Panel>
              </div>
            </div>
          </div>

          {/* Right: plates + helmets, or the session report */}
          <div className="flex flex-col gap-4 xl:col-span-5">
            {isReport ? (
              <SessionReportView report={reportView} onBack={() => setView("live")} />
            ) : (
              <>
                <PlateWall plates={plates} compact />
                <HelmetPanel twoWheelers={twoWheelerStatuses} violations={violations} activeIds={activeViolationIds} />
              </>
            )}
          </div>
        </div>

        {/* ── Detail tables ──────────────────────────────────────────────── */}
        {!isReport && (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
            <div className="glass-card rounded-2xl bg-white/55 p-4 shadow-sm xl:col-span-8">
              <TwoWheelerSafetyTable statuses={twoWheelerStatuses} />
            </div>
            <div className="glass-card rounded-2xl bg-white/55 p-4 shadow-sm xl:col-span-4">
              <PedestrianDemographics data={pedestrians} />
            </div>
          </div>
        )}

        <AnimatePresence>
          {paused && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-sky-dark px-4 py-2 text-[11px] font-semibold text-white shadow-lg"
            >
              Dashboard paused · the analysis keeps running · press Space to resume
            </motion.div>
          )}
        </AnimatePresence>

        {alert && isLiveSrc && (
          <div className="fixed bottom-6 right-6 z-50 max-w-sm">
            <AlertBanner violation={alert} onDismiss={() => setAlert(null)} />
          </div>
        )}
      </div>
    </div>
  );
}
