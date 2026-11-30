import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Bike, Car, CheckCircle2, Download, Footprints, Pause, Play, ScanText, ShieldAlert, Square, WifiOff, X } from "lucide-react";
import { stopAnalysis } from "../lib/api";
import { useAnalysisFeed } from "../hooks/useAnalysisFeed";
import { buildReport, downloadText, formatDuration, hasPlate, reportToCsv } from "../lib/data";
import FramePanel from "../components/FramePanel";
import SessionReport from "../components/SessionReport";
import { CountTimeline, CountsBreakdown, PedestrianSummary, PlatesTable, TwoWheelerTable, ViolationsList } from "../components/analysis";
import { Alert, Badge, Button, Card, CardHeader, Plate, Stat, StatusDot, Tabs } from "../components/ui";

function useElapsed(startedAt, running) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  return startedAt ? Math.max(0, (now - startedAt) / 1000) : 0;
}

/** Shows a toast for each helmet violation that appears while a run is in progress. */
function useViolationToasts(violations, running) {
  const seen = useRef(new Set());
  const [toasts, setToasts] = useState([]);
  useEffect(() => {
    const keys = violations.map((v) => `${v.track_id}|${v.violation_type}`);
    if (!running) {
      keys.forEach((k) => seen.current.add(k)); // finished or old runs: remember, don't announce
      return;
    }
    const fresh = violations.filter((v, i) => !seen.current.has(keys[i]));
    keys.forEach((k) => seen.current.add(k));
    if (fresh.length) setToasts((t) => [...t, ...fresh.map((v) => ({ ...v, id: `${v.track_id}-${v.violation_type}-${Date.now()}` }))].slice(-3));
  }, [violations, running]);
  useEffect(() => {
    if (!toasts.length) return undefined;
    const id = setTimeout(() => setToasts((t) => t.slice(1)), 6000);
    return () => clearTimeout(id);
  }, [toasts]);
  return [toasts, (id) => setToasts((t) => t.filter((x) => x.id !== id))];
}

function ConnectionBadge({ conn, running, videoDone, source }) {
  if (conn === "unauthorized") return <Badge tone="warning">API key rejected</Badge>;
  if (conn !== "open")
    return (
      <Badge tone="danger">
        <WifiOff className="h-3 w-3" aria-hidden /> {conn === "connecting" ? "Connecting…" : "Disconnected — retrying"}
      </Badge>
    );
  if (running)
    return (
      <Badge tone="success">
        <StatusDot tone="success" pulse /> {source === "LIVE" || source === "WEBCAM" ? "Live" : "Processing"}
      </Badge>
    );
  if (videoDone) return <Badge tone="info">Finished</Badge>;
  return <Badge>Idle</Badge>;
}

export default function LiveMonitor() {
  const { conn, data, frozen, toggleFreeze, reset, reconnect } = useAnalysisFeed();
  const [tab, setTab] = useState("plates");
  const [view, setView] = useState("live"); // live | report
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState("");
  const elapsed = useElapsed(data.startedAt, data.running);
  const [toasts, dismissToast] = useViolationToasts(data.violations, data.running);

  const hasData = data.counts.total > 0 || data.plates.length > 0 || data.twoWheelers.length > 0 || data.pedestrians.total > 0;
  const platesRead = data.plates.filter((p) => hasPlate(typeof p === "string" ? p : p.plate)).length;
  const finalReport = data.report;

  useEffect(() => {
    if (!finalReport) setView("live");
  }, [finalReport]);

  const stop = async () => {
    setStopping(true);
    setStopError("");
    try {
      await stopAnalysis();
      reset();
    } catch (e) {
      setStopError(e.message);
    } finally {
      setStopping(false);
    }
  };

  const exportCurrent = () => {
    const report =
      finalReport ||
      buildReport({ counts: data.counts, plates: data.plates, twoWheelers: data.twoWheelers, pedestrians: data.pedestrians, violations: data.violations });
    downloadText(`iris_${finalReport ? "session_report" : "live_snapshot"}_${Date.now()}.csv`, reportToCsv(report));
  };

  const tabs = [
    { id: "plates", label: "Number plates", count: platesRead },
    { id: "helmets", label: "Helmet checks", count: data.twoWheelers.length },
    { id: "violations", label: "Violations", count: data.violations.length, alert: true },
    { id: "pedestrians", label: "Pedestrians", count: data.pedestrians.total },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-slate-900">Live monitor</h1>
          <ConnectionBadge conn={conn} running={data.running} videoDone={data.videoDone} source={data.source} />
          {data.running && <span className="font-mono text-xs text-slate-500">{formatDuration(elapsed)}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {conn === "reconnecting" && (
            <Button variant="ghost" size="sm" onClick={reconnect}>
              Reconnect now
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={frozen ? Play : Pause}
            onClick={toggleFreeze}
            disabled={!data.running && !frozen}
            title="Freeze the dashboard; analysis keeps running on the server"
          >
            {frozen ? "Resume view" : "Freeze view"}
          </Button>
          <Button variant="secondary" size="sm" icon={Download} onClick={exportCurrent} disabled={!hasData}>
            Export CSV
          </Button>
          <Button variant="danger" size="sm" icon={Square} onClick={stop} loading={stopping} disabled={!data.running}>
            Stop analysis
          </Button>
        </div>
      </div>

      {stopError && <Alert tone="danger">{stopError}</Alert>}

      {finalReport && (
        <Alert
          tone="success"
          title="Video finished — the final report is ready"
          action={
            <div className="flex gap-1 rounded-lg bg-white/70 p-1">
              {["live", "report"].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${view === v ? "bg-emerald-600 text-white" : "text-emerald-800 hover:bg-emerald-100"}`}
                >
                  {v === "live" ? "Dashboard" : "Final report"}
                </button>
              ))}
            </div>
          }
        >
          Counts below are final: each vehicle was counted once when it crossed the line.
        </Alert>
      )}

      {view === "report" && finalReport ? (
        <SessionReport report={finalReport} title="Final report" />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <div className="space-y-4 xl:col-span-2">
              <Card className="p-2">
                <FramePanel
                  source={data.source}
                  fps={data.fps}
                  running={data.running}
                  frozen={frozen}
                  emptyTitle={conn !== "open" ? "Waiting for the backend" : data.videoDone ? "Video finished" : "No analysis running"}
                  emptyText={
                    conn !== "open"
                      ? "The live feed reconnects automatically when the backend is up."
                      : data.videoDone
                        ? "Open the final report above for the results."
                        : "Start one from New analysis; frames appear here as they are processed."
                  }
                />
              </Card>
              <Card>
                <CardHeader
                  title="Vehicles counted over time"
                  subtitle="Cumulative count since this run started"
                  icon={Activity}
                  actions={data.running && data.fps > 0 ? <span className="font-mono text-xs text-slate-500">{data.fps.toFixed(1)} fps</span> : null}
                />
                <CountTimeline points={data.timeline} />
              </Card>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Vehicles" value={data.counts.total} icon={Car} />
                <Stat label="Two-wheelers" value={data.counts.two_wheeler} icon={Bike} />
                <Stat label="Plates read" value={platesRead} icon={ScanText} />
                <Stat label="Violations" value={data.violations.length} icon={ShieldAlert} tone={data.violations.length ? "danger" : "neutral"} />
              </div>
              <Card>
                <CardHeader title="Vehicles by class" icon={Car} />
                <CountsBreakdown counts={data.counts} />
              </Card>
              <Card>
                <CardHeader title="Pedestrians" icon={Footprints} />
                <PedestrianSummary pedestrians={data.pedestrians} />
              </Card>
            </div>
          </div>

          <Card>
            <Tabs tabs={tabs} value={tab} onChange={setTab} label="Detections" />
            {tab === "plates" && <PlatesTable plates={data.plates} />}
            {tab === "helmets" && <TwoWheelerTable rows={data.twoWheelers} />}
            {tab === "violations" && <ViolationsList violations={data.violations} />}
            {tab === "pedestrians" && <PedestrianSummary pedestrians={data.pedestrians} />}
          </Card>

          {!hasData && conn === "open" && !data.running && (
            <p className="text-center text-sm text-slate-500">
              Nothing to show yet.{" "}
              <Link to="/" className="font-medium text-sky-700 hover:underline">
                Start an analysis
              </Link>
            </p>
          )}
        </>
      )}

      <div className="pointer-events-none fixed bottom-4 right-4 z-40 flex w-80 flex-col gap-2" aria-live="assertive">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-xl border border-rose-200 bg-white p-3 shadow-lg">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900">
                {t.violation_type === "no_helmet_pillion" ? "Pillion without helmet" : "Rider without helmet"}
              </p>
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono">#{t.track_id}</span>
                {hasPlate(t.plate) && <Plate value={t.plate} />}
              </div>
            </div>
            <button type="button" onClick={() => dismissToast(t.id)} className="rounded p-0.5 text-slate-400 hover:bg-slate-100" aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {data.videoDone && !finalReport && (
        <Alert tone="info" title="Video finished">
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Waiting for the final summary from the backend…
          </span>
        </Alert>
      )}
    </div>
  );
}
