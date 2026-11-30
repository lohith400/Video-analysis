import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Pause, Download, Square, Activity, Compass } from "lucide-react";
import VideoFeed from "../components/VideoFeed";
import VehicleCounts from "../components/VehicleCounts";
import PlateTable from "../components/PlateTable";
import TwoWheelerSafetyTable from "../components/TwoWheelerSafetyTable";
import AlertBanner from "../components/AlertBanner";
import SessionReportView from "../components/SessionReportView";
import PedestrianDemographics from "../components/PedestrianDemographics";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { api, wsUrlWithAuth } from "../api";
import { buildReport, downloadText, hasPlate, reportToCsv } from "../lib/data";
import { saveSession } from "../lib/history";
import { runCommand, useCommand, useHotkeys } from "../hooks/useHotkeys";
import { useToast } from "../components/Toaster";
const RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECTS     = 10;

// ── Live Panel (Command Center daylight widget) ───────────────────────────
function LivePanel({ counts, plates, twoWheelerStatuses, violations, pedestrians, isVideoProcessing }) {
  return (
    <div className="flex flex-col gap-4">
      {/* Active state badge */}
      <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/50 border border-sky-border/30 shadow-inner">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full live-pulse ${isVideoProcessing ? "bg-amber-500" : "bg-red-500"}`} />
          <span className="font-heading font-extrabold text-[10px] uppercase tracking-wider text-sky-dark">
            {isVideoProcessing ? "YOLO PIPELINE BATCH CAPTURE" : "REAL-TIME BROADCAST STREAMING"}
          </span>
        </div>
        <span className="font-mono text-[9px] font-extrabold text-sky-default">
          STATUS: ACTIVE
        </span>
      </div>

      <div className="glass-card rounded-2xl p-4 shadow-sm">
        <VehicleCounts counts={counts} />
      </div>

      <div className="glass-card rounded-2xl p-4 shadow-sm">
        <PlateTable plates={plates} />
      </div>

      <div className="glass-card rounded-2xl p-4 shadow-sm">
        <TwoWheelerSafetyTable statuses={twoWheelerStatuses} />
      </div>

      {/* Pedestrians Demographic Section */}
      <div className="glass-card rounded-2xl p-4 shadow-sm">
        <PedestrianDemographics data={pedestrians} />
      </div>

      {/* Helmet Violations Section */}
      <div className="glass-card rounded-2xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-heading font-extrabold text-xs text-sky-dark uppercase tracking-wider flex items-center gap-1.5">
            🏍️ Helmet Violations
          </h3>
          <span className={`px-2 py-0.5 rounded-full font-mono text-xs font-bold text-white ${violations && violations.length > 0 ? "bg-red-500 animate-pulse" : "bg-sky-border/40 text-sky-dark/40"}`}>
            {violations?.length ?? 0}
          </span>
        </div>
        
        {violations && violations.length > 0 ? (
          <div className="flex flex-col gap-2 max-h-[220px] overflow-y-auto pr-1 custom-scrollbar">
            {violations.map((v, i) => {
              const formattedTime = v.timestamp ? new Date(v.timestamp).toLocaleTimeString() : "";
              return (
                <div 
                  key={i} 
                  className="flex items-center justify-between p-2.5 bg-red-50/30 border-l-4 border-red-500 rounded-lg shadow-sm"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-lg">🏍️</span>
                    <div>
                      <div className="text-[10px] font-mono font-bold text-sky-dark">
                        ID: {v.track_id} | <span className="font-sans uppercase tracking-wider text-red-600 font-extrabold">{v.plate || "UNKNOWN"}</span>
                      </div>
                      <div className="text-[9px] font-heading font-extrabold text-red-500/80 uppercase">
                        {v.violation_type?.replace("no_helmet", "No Helmet").replace("_", " ")}
                      </div>
                    </div>
                  </div>
                  <span className="text-[9px] font-mono text-sky-dark/50">{formattedTime}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 py-4 bg-emerald-50/20 border border-emerald-100/50 rounded-xl">
            <span className="text-emerald-500 text-sm">✓</span>
            <span className="text-[10px] font-heading font-extrabold text-emerald-600 uppercase tracking-wider">
              No violations detected
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// Helper to normalize backend vehicle counts to the lowercase, hyphenated keys expected by the frontend
const mapVehicleCounts = (backendCounts) => {
  if (!backendCounts) return {};
  const mapped = {
    car: 0,
    motorcycle: 0,
    bus: 0,
    truck: 0,
    "auto-rickshaw": 0,
    bicycle: 0,
    others: 0,
    total: backendCounts.total || 0,
  };

  Object.entries(backendCounts).forEach(([key, val]) => {
    const k = key.toLowerCase();
    if (k === "car") {
      mapped.car = val;
    } else if (k === "bike/motorcycle" || k === "motorcycle" || k === "scooter") {
      mapped.motorcycle += val;
    } else if (k === "bus") {
      mapped.bus = val;
    } else if (k === "truck") {
      mapped.truck = val;
    } else if (k === "auto rickshaw" || k === "auto-rickshaw") {
      mapped["auto-rickshaw"] = val;
    } else if (k === "bicycle") {
      mapped.bicycle = val;
    } else if (k === "van" || k === "others") {
      mapped.others += val;
    }
  });

  return mapped;
};

// ── Main Page Component ───────────────────────────────────────────────────
export default function LiveAnalysis() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [frameData,       setFrameData]       = useState(null);
  const [fps,             setFps]             = useState(null);
  const [source,          setSource]          = useState("VIDEO");
  const [wsStatus,        setWsStatus]        = useState("idle");
  const [mode,            setMode]            = useState("video");

  const [counts,             setCounts]             = useState({});
  const [plates,             setPlates]             = useState([]);
  const [violations,         setViolations]         = useState([]);
  const [twoWheelerStatuses, setTwoWheelerStatuses] = useState([]);
  const [pedestrians,        setPedestrians]        = useState({ total: 0, males: 0, females: 0, children: 0 });

  const [videoSummary,    setVideoSummary]    = useState(null);
  const [videoProcessing, setVideoProcessing] = useState(false);
  const [paused,          setPaused]          = useState(false);
  const [alert,           setAlert]           = useState(null);

  // Confidence chart rolling stats
  // Real pipeline FPS, sampled once per second from backend messages
  const [confidenceHistory, setConfidenceHistory] = useState([]);

  // Rolling traffic density stats
  // Real cumulative vehicle count, sampled once per second from backend messages
  const [densityHistory, setDensityHistory] = useState([]);
  const lastSampleRef = useRef(0);
  const [framesReceived, setFramesReceived] = useState(0);

  // Session telemetrics duration
  const [duration, setDuration] = useState(0);
  const durationTimerRef = useRef(null);

  const wsRef          = useRef(null);
  const pausedRef      = useRef(false);
  const reconnectCount = useRef(0);
  const reconnectTimer = useRef(null);
  const mountedRef     = useRef(true);
  const violationCountRef = useRef(0);

  // ── Session Duration Counter ─────────────────────────────────────────────
  useEffect(() => {
    if (wsStatus === "open" && !paused && (videoProcessing || source === "WEBCAM" || source === "LIVE")) {
      durationTimerRef.current = setInterval(() => {
        setDuration(d => d + 1);
      }, 1000);
    } else {
      clearInterval(durationTimerRef.current);
    }
    return () => clearInterval(durationTimerRef.current);
  }, [wsStatus, paused, videoProcessing, source]);

  // ── WebSocket Connectivity ────────────────────────────────────────────────
  const connect = useCallback(() => {
    if (!mountedRef.current) return;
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
      try {
        const data = JSON.parse(e.data);

        if (data.frame) {
          setFrameData(data.frame);
          setFramesReceived((n) => n + 1);
        }
        if (data.fps !== undefined) setFps(data.fps);
        if (data.source)            setSource(data.source.toUpperCase());

        const currentMode = data.mode || "video";
        setMode(currentMode);

        // Sample real values once per second while the pipeline is running
        const nowMs = Date.now();
        if (data.running && nowMs - lastSampleRef.current >= 1000) {
          lastSampleRef.current = nowMs;
          setConfidenceHistory(prev => [...prev.slice(-59), { time: `${prev.length}s`, score: Number(data.fps) || 0 }]);
          setDensityHistory(prev => [...prev.slice(-299), { time: `${prev.length}s`, density: data.counts?.total || 0 }]);
        }

        if (currentMode === "live") {
          setVideoProcessing(false);
          setVideoSummary(null);

          if (data.counts) setCounts(mapVehicleCounts(data.counts));

          // The backend sends the full cumulative lists on every message, so replace them
          if (Array.isArray(data.plates)) setPlates(data.plates);
          if (Array.isArray(data.violations)) {
            setViolations(data.violations);
            if (data.violations.length > violationCountRef.current)
              setAlert(data.violations[data.violations.length - 1]);
            violationCountRef.current = data.violations.length;
          }
          if (data.pedestrians) setPedestrians(data.pedestrians);
          if (Array.isArray(data.two_wheeler_statuses)) setTwoWheelerStatuses(data.two_wheeler_statuses);

        } else {
          // VIDEO processing mode
          if (data.video_done && data.video_summary) {
            setVideoProcessing(false);
            const mappedSummary = {
              ...data.video_summary,
              counts: mapVehicleCounts(data.video_summary.counts)
            };
            setVideoSummary(mappedSummary);

            if (Array.isArray(data.video_summary.plates) && data.video_summary.plates.length > 0) {
              setPlates(data.video_summary.plates);
            }
            if (data.video_summary.counts) {
              setCounts(mappedSummary.counts);
            }
            if (Array.isArray(data.video_summary.two_wheeler_statuses) && data.video_summary.two_wheeler_statuses.length > 0) {
              setTwoWheelerStatuses(data.video_summary.two_wheeler_statuses);
            }
            if (data.video_summary.pedestrians) {
              setPedestrians(data.video_summary.pedestrians);
            }
            if (Array.isArray(data.video_summary.violations)) {
              setViolations(data.video_summary.violations);
            }
          } else {
            setVideoProcessing(true);
            setVideoSummary(null);

            if (data.counts) setCounts(mapVehicleCounts(data.counts));

            // Cumulative lists from the backend: replace, don't merge
            if (Array.isArray(data.plates)) setPlates(data.plates);
            if (Array.isArray(data.violations)) setViolations(data.violations);
            if (data.pedestrians) setPedestrians(data.pedestrians);
            if (Array.isArray(data.two_wheeler_statuses)) setTwoWheelerStatuses(data.two_wheeler_statuses);
          }
        }
      } catch { /* ignore parsing errors */ }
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
      if (!mountedRef.current) return;
      setWsStatus("error");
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

  const handleStop = async () => {
    try {
      await api.post(`/stop`);
      toast({ title: "Analysis stopped", description: "The pipeline was stopped and the dashboard cleared.", tone: "info" });
    } catch {
      toast({ title: "Could not stop the analysis", description: "The backend did not respond. Check that server.py is running.", tone: "error" });
    }
    wsRef.current?.close();
    setFrameData(null); 
    setCounts({}); 
    setPlates([]);
    setViolations([]); 
    setTwoWheelerStatuses([]);
    setFps(null); 
    setWsStatus("idle");
    setVideoSummary(null); 
    setVideoProcessing(false);
    setDuration(0);
    setPedestrians({ total: 0, males: 0, females: 0, children: 0 });
    setDensityHistory([]);
    setConfidenceHistory([]);
    setFramesReceived(0);
  };

  const handleExportCSV = () => {
    const report = buildReport({
      counts: videoSummary?.counts || counts,
      plates: videoSummary?.plates || plates,
      twoWheelers: videoSummary?.two_wheeler_statuses || twoWheelerStatuses,
      pedestrians: videoSummary?.pedestrians || pedestrians,
      perVehicle: videoSummary?.per_vehicle || [],
      violations: videoSummary?.violations || violations,
      generatedAt: videoSummary?.generatedAt,
    });
    downloadText(`iris_traffic_report_${Date.now()}.csv`, reportToCsv(report));
    toast({ title: "CSV exported", description: `${report.counts.total} vehicles, ${report.plates.length} plates, ${report.violations.length} violations.`, tone: "success" });
  };

  const formatDuration = (sec) => {
    const m = Math.floor(sec / 60).toString().padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const isActive     = wsStatus === "open" && !!frameData;
  const canExport    = (counts.total || 0) > 0 || plates.length > 0 || twoWheelerStatuses.length > 0;
  const isLiveSrc    = source === "LIVE" || source === "WEBCAM";

  const statusLabel = {
    idle: "● SYSTEM IDLE", 
    connecting: "◌ TELEMETRY SYNCING...",
    open: "● PIPELINE SYNCHRONIZED", 
    closed: "○ DISCONNECTED", 
    error: "⚠ PIPELINE ERROR",
  }[wsStatus] ?? "○ OFFLINE";

  const [activeTabMode, setActiveTabMode] = useState("auto"); // "auto" | "live" | "report"
  const showSummary = mode === "video" && !!videoSummary && !videoProcessing;
  const isSummaryActive = activeTabMode === "report" || (activeTabMode === "auto" && showSummary);

  const activeReport = {
    generatedAt: videoSummary?.generatedAt || new Date().toISOString(),
    vehicleCounts: videoSummary?.counts || counts || {},
    humans: videoSummary?.pedestrians || pedestrians || { total: 0, males: 0, females: 0, children: 0, unknown: 0 },
    plates: videoSummary?.plates || plates || [],
    twoWheelers: videoSummary?.two_wheeler_statuses || twoWheelerStatuses || [],
    perVehicle: videoSummary?.per_vehicle || []
  };

  // ── Notifications + session history ────────────────────────────────────
  const seenViolations = useRef(null);
  useEffect(() => {
    const keys = violations.map((v) => `${v.track_id}|${v.violation_type}`);
    if (seenViolations.current === null || !videoProcessing) {
      // first load or finished run: remember silently (live streams use the alert banner)
      seenViolations.current = new Set([...(seenViolations.current || []), ...keys]);
      return;
    }
    violations.forEach((v, i) => {
      if (seenViolations.current.has(keys[i])) return;
      seenViolations.current.add(keys[i]);
      toast({
        tone: "warning",
        title: v.violation_type === "no_helmet_pillion" ? "Pillion without helmet" : "Rider without helmet",
        description: `Track #${v.track_id}${hasPlate(v.plate) ? ` · ${v.plate}` : " · plate not read yet"}`,
        duration: 6000,
      });
    });
  }, [violations, videoProcessing, toast]);

  // Save + announce each finished video exactly once (the backend re-sends the summary on every message)
  const savedRunRef = useRef(false);
  useEffect(() => {
    if (videoProcessing) savedRunRef.current = false;
  }, [videoProcessing]);
  useEffect(() => {
    if (!videoSummary || videoProcessing || savedRunRef.current) return;
    savedRunRef.current = true;
    const report = {
      generatedAt: videoSummary.generatedAt || new Date().toISOString(),
      vehicleCounts: videoSummary.counts || {},
      humans: videoSummary.pedestrians || {},
      plates: videoSummary.plates || [],
      twoWheelers: videoSummary.two_wheeler_statuses || [],
      perVehicle: videoSummary.per_vehicle || [],
    };
    if (!saveSession(report, { source: "video" }).saved) return; // already saved (e.g. page reopened)
    toast({
      tone: "success",
      title: "Session complete",
      description: `Final report ready: ${report.vehicleCounts.total || 0} vehicles. Saved to Recent sessions in Analytics.`,
      duration: 7000,
    });
  }, [videoSummary, videoProcessing, toast]);

  // ── Keyboard shortcuts + command palette actions ────────────────────────
  const toggleReport = () => setActiveTabMode((m) => (m === "report" || (m === "auto" && showSummary) ? "live" : "report"));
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
    report: () => setActiveTabMode("report"),
    stop: () => wsStatus === "open" && handleStop(),
  });

  // ── Swipe between Real-time and Report on touch screens ─────────────────
  const swipe = useRef(null);
  const swipeHandlers = {
    onTouchStart: (e) => {
      const t = e.touches[0];
      swipe.current = { x: t.clientX, y: t.clientY };
    },
    onTouchEnd: (e) => {
      if (!swipe.current) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - swipe.current.x;
      const dy = t.clientY - swipe.current.y;
      swipe.current = null;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 50) setActiveTabMode(dx < 0 ? "report" : "live");
    },
  };

  return (
    <div className="min-h-[calc(100vh-69px)] py-6 px-6 relative bg-sky-lightest">
      
      {/* Dashboard frame structure */}
      <div className="max-w-screen-xl mx-auto flex flex-col gap-6">

        {/* ── Subtitle Control Header ──────────────────────────────────────── */}
        <div className="flex items-center justify-between py-2.5 px-5 rounded-2xl glass-card border-glow-pulse">
          <div className="flex items-center gap-3">
            <h2 className="font-heading font-extrabold text-sm text-sky-dark uppercase tracking-wide">
              Live Operations Control
            </h2>
            <span
              className={`px-3 py-0.5 rounded-full text-[9px] font-heading font-extrabold shadow-sm ${
                isLiveSrc
                  ? "bg-red-500 text-sky-lightest"
                  : videoProcessing
                  ? "bg-amber-500 text-sky-lightest animate-pulse"
                  : "bg-sky-default text-sky-lightest"
              }`}
            >
              {isLiveSrc ? "🔴 LIVE CHANNEL" : videoProcessing ? "⏳ RENDERING CHANNEL" : "📹 STATIC TAPE"}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-[10px] font-bold text-sky-dark flex items-center gap-2">
              <span className={`w-1.5 h-1.5 rounded-full ${wsStatus === "open" ? "bg-emerald-500 animate-ping" : "bg-sky-border"}`} />
              {statusLabel}
            </span>

            {wsStatus !== "open" && wsStatus !== "connecting" && (
              <button
                onClick={() => { reconnectCount.current = 0; connect(); }}
                className="px-3 py-1.5 rounded-xl font-heading font-extrabold text-[10px] uppercase text-sky-lightest bg-sky-default hover:bg-sky-dark shadow transition-all duration-300"
              >
                Sync Terminal
              </button>
            )}

            <button
              onClick={() => navigate("/")}
              className="px-3 py-1.5 rounded-xl font-heading font-extrabold text-[10px] uppercase text-sky-default border border-sky-border bg-white hover:bg-sky-surface transition-all duration-300 shadow-sm"
            >
              ← Terminate Session
            </button>
          </div>
        </div>

        {/* ── Live heatmaps or processing overlays ─────────────────────────── */}
        <AnimatePresence>
          {isActive && (
            <motion.div
              className={`px-4 py-2 text-[10px] font-heading font-bold rounded-xl border flex items-center justify-between ${
                showSummary 
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700" 
                  : isLiveSrc 
                  ? "bg-red-50/50 border-red-200 text-red-700 animate-pulse" 
                  : "bg-amber-50/30 border-amber-200 text-amber-700"
              }`}
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <div className="flex items-center gap-2">
                <span className="text-sm">{showSummary ? "✅" : "📡"}</span>
                <span>
                  {showSummary ? (
                    <>SESSION SUCCESS: Total vehicles and read plates mapped across overall timeframe.</>
                  ) : isLiveSrc ? (
                    <>LIVE CAPTURE: Real-time road camera rendering at {fps ? fps.toFixed(1) : "--"} frames per second.</>
                  ) : (
                    <>BATCH RENDERING: Processing uploaded video file frames. Cumulative totals updating below.</>
                  )}
                </span>
              </div>
              <span className="font-mono">{formatDuration(duration)}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Two-Column Layout ────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-10 gap-6 items-start">

          {/* LEFT COLUMN: Feed & Scrubber (60% / 6 Cols) */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            
            {/* Cinematic Camera Feed Wrap */}
            <div className="glass-card rounded-2xl p-3 border-glow-pulse shadow-md relative overflow-hidden bg-white/40">
              <VideoFeed frameData={frameData} fps={fps} source={source} isActive={isActive} plates={plates} />
            </div>

            {/* Timed Density Heatmap Scrubber */}
            <div className="glass-card rounded-2xl p-4 shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between font-heading font-extrabold text-[10px] tracking-wide text-sky-dark uppercase">
                <span className="flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-sky-default" />
                  Traffic Congestion Timeline tracking
                </span>
                <span className="font-mono font-bold text-sky-default">
                  {densityHistory.length > 1 ? "VEHICLES COUNTED OVER TIME" : "WAITING FOR DETECTIONS"}
                </span>
              </div>

              {/* Real-time Density Area Chart */}
              <div className="h-16 w-full mt-1.5 relative overflow-hidden rounded-xl border border-sky-border/30 bg-sky-surface/10">
                {densityHistory.length < 2 ? (
                  <div className="absolute inset-0 flex items-center justify-center font-mono text-[9px] text-sky-default/50 tracking-widest uppercase z-10">
                    NO DATA YET
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={densityHistory} margin={{ top: 5, right: 5, left: 5, bottom: 5 }}>
                      <defs>
                        <linearGradient id="densityChartGlow" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0284C7" stopOpacity={0.45}/>
                          <stop offset="95%" stopColor="#0284C7" stopOpacity={0.0}/>
                        </linearGradient>
                      </defs>
                      <Area 
                        type="monotone" 
                        dataKey="density" 
                        stroke="#0284C7" 
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#densityChartGlow)" 
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="flex justify-between font-mono text-[8px] text-sky-dark/40 uppercase">
                <span>00:00 START</span>
                <span>VEHICLES COUNTED: {counts.total || 0}</span>
                <span>{formatDuration(duration)} END</span>
              </div>
            </div>

            {/* Source Switcher Pill Tabs */}
            <div className="glass-card rounded-full p-1.5 shadow-sm flex justify-between items-center border-sky-border/30 bg-white/40">
              <span className="px-4 font-heading font-bold text-[10px] text-sky-dark/50 uppercase tracking-widest">Select Signal Input</span>
              <div className="flex gap-1.5 font-heading text-[10px] font-extrabold uppercase select-none">
                {["VIDEO", "IMAGE", "WEBCAM", "RTSP"].map((src) => {
                  const active = source === src || (src === "VIDEO" && source === "FILE") || (src === "RTSP" && (source === "LIVE" || source.startsWith("RTSP")));
                  return (
                    <div
                      key={src}
                      className={`px-4 py-1.5 rounded-full select-none cursor-default transition-all duration-300 ${
                        active 
                          ? "bg-sky-default text-sky-lightest shadow-sm font-bold border-glow-pulse" 
                          : "text-sky-dark/50 hover:text-sky-default"
                      }`}
                    >
                      {src}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Stats & Controls (40% / 4 Cols) */}
          <div className="lg:col-span-4 flex flex-col gap-4" {...swipeHandlers}>

            {/* Mode Switcher Pill: Real-Time vs Session Report */}
            <div className="flex rounded-xl p-1 bg-white/60 border border-sky-border/40 shadow-inner">
              <button
                type="button"
                onClick={() => setActiveTabMode("live")}
                className={`flex-1 py-1.5 rounded-lg text-[10px] font-heading font-extrabold uppercase transition-all duration-200 flex items-center justify-center gap-1.5 ${
                  !isSummaryActive
                    ? "bg-sky-default text-white shadow-sm"
                    : "text-sky-dark/60 hover:text-sky-dark"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isActive ? "bg-emerald-400 animate-pulse" : "bg-sky-border"}`} />
                Real-Time Telemetry
              </button>
              <button
                type="button"
                onClick={() => setActiveTabMode("report")}
                className={`flex-1 py-1.5 rounded-lg text-[10px] font-heading font-extrabold uppercase transition-all duration-200 flex items-center justify-center gap-1.5 ${
                  isSummaryActive
                    ? "bg-sky-default text-white shadow-sm"
                    : "text-sky-dark/60 hover:text-sky-dark"
                }`}
              >
                <span>📋</span>
                Session Report
                {(plates.length > 0 || (twoWheelerStatuses && twoWheelerStatuses.length > 0)) && (
                  <span className={`px-1.5 py-0.2 rounded-full text-[8px] font-mono font-bold ${
                    isSummaryActive ? "bg-white/25 text-white" : "bg-sky-default/10 text-sky-default"
                  }`}>
                    {plates.length}
                  </span>
                )}
              </button>
            </div>

            {isSummaryActive ? (
              /* Session finalized report summary */
              <SessionReportView 
                report={activeReport} 
                onBack={() => setActiveTabMode("live")} 
              />
            ) : (
              /* Active frame counting stats modules */
              <LivePanel
                counts={counts}
                plates={plates}
                twoWheelerStatuses={twoWheelerStatuses}
                violations={violations}
                pedestrians={pedestrians}
                isVideoProcessing={videoProcessing}
              />
            )}

            {/* Detection confidence sparkline graph card */}
            <div className="glass-card rounded-2xl p-4 shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between font-heading font-extrabold text-[10px] tracking-wide text-sky-dark uppercase">
                <span className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-sky-default" />
                  Pipeline Speed (FPS)
                </span>
                <span className="font-mono text-sky-default">
                  {confidenceHistory.length
                    ? `${(confidenceHistory.reduce((a, p) => a + p.score, 0) / confidenceHistory.length).toFixed(1)} AVG`
                    : fps ? fps.toFixed(1) : "OFFLINE"}
                </span>
              </div>
              
              <div className="h-16 w-full mt-1.5">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={confidenceHistory} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="liveConfidenceGlow" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0284C7" stopOpacity={0.4}/>
                        <stop offset="95%" stopColor="#0284C7" stopOpacity={0.0}/>
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="time" hide />
                    <YAxis domain={[0, "auto"]} hide />
                    <Area 
                      type="monotone" 
                      dataKey="score" 
                      stroke="#0284C7" 
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#liveConfidenceGlow)" 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4-Item Micro Stats grid strip */}
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: "Duration", val: formatDuration(duration) },
                { label: "Frames", val: framesReceived },
                { label: "Pipeline FPS", val: fps ? fps.toFixed(1) : "0.0" },
                { label: "Detections", val: counts.total || 0 }
              ].map((stat, i) => (
                <div key={i} className="glass-card rounded-xl p-2.5 text-center shadow-sm">
                  <span className="block text-[8px] font-heading font-bold text-sky-dark/40 uppercase leading-none mb-1.5">{stat.label}</span>
                  <span className="font-mono text-[11px] font-extrabold text-sky-dark leading-tight block">{stat.val}</span>
                </div>
              ))}
            </div>

            {/* Sticky Floating Controls Bar */}
            <div className="glass-card rounded-2xl p-4 shadow-md border-glow-pulse">
              <h3 className="font-heading font-extrabold text-[10px] tracking-widest text-sky-dark/70 uppercase mb-3.5">
                Pipeline Controls Terminal
              </h3>
              <div className="flex gap-2 font-heading font-bold text-xs uppercase">
                <button
                  onClick={togglePause}
                  title="Pause / resume the dashboard (Space)"
                  disabled={!isActive}
                  className={`flex-1 py-2.5 rounded-xl border flex items-center justify-center gap-1.5 tracking-wide select-none transition-all duration-300 ${
                    isActive
                      ? "bg-sky-default hover:bg-sky-dark text-sky-lightest cursor-pointer shadow-md"
                      : "bg-sky-surface text-sky-default/30 border-transparent cursor-not-allowed"
                  }`}
                >
                  {paused ? (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </>
                  )}
                </button>
                <button
                  onClick={handleExportCSV}
                  title="Export session CSV (E)"
                  disabled={!canExport}
                  className={`flex-1 py-2.5 rounded-xl border flex items-center justify-center gap-1.5 tracking-wide select-none transition-all duration-300 ${
                    canExport
                      ? "border-sky-default text-sky-default hover:bg-sky-surface cursor-pointer shadow-sm"
                      : "border-sky-border text-sky-default/30 bg-white/20 cursor-not-allowed"
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV Logs
                </button>
                <button
                  onClick={handleStop}
                  title="Stop the analysis"
                  disabled={wsStatus !== "open"}
                  className={`flex-1 py-2.5 rounded-xl border flex items-center justify-center gap-1.5 tracking-wide select-none transition-all duration-300 ${
                    wsStatus === "open"
                      ? "border-red-200 text-red-600 bg-red-50 hover:bg-red-100 cursor-pointer"
                      : "border-sky-border text-sky-default/30 bg-white/20 cursor-not-allowed"
                  }`}
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop
                </button>
              </div>
            </div>

          </div>

        </div>

        {/* Global Floating Toast Alert banner */}
        {alert && isLiveSrc && (
          <div className="fixed bottom-6 right-6 z-50 max-w-sm">
            <AlertBanner violation={alert} onDismiss={() => setAlert(null)} />
          </div>
        )}

      </div>

    </div>
  );
}