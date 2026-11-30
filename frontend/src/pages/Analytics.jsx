import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Car, FileUp, Footprints, RefreshCw, ScanText, ShieldAlert } from "lucide-react";
import { getAnalytics } from "../lib/api";
import { parseAnalyticsResponse, parseTrafficLogText } from "../lib/trafficLog";
import { VEHICLE_CLASSES, formatClock } from "../lib/data";
import SessionReport from "../components/SessionReport";
import { Alert, Button, Card, CardHeader, EmptyState, Stat } from "../components/ui";

const axis = { tick: { fontSize: 11, fill: "#94a3b8" }, tickLine: false, axisLine: false };
const tooltipStyle = { fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" };

function ClassMixChart({ series }) {
  const keys = VEHICLE_CLASSES.filter((c) => series.some((p) => p[c.key] > 0));
  return (
    <div className="h-72 px-2 pb-2 pt-3">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 4, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="#f1f5f9" vertical={false} />
          <XAxis dataKey="time" tickFormatter={formatClock} minTickGap={48} {...axis} />
          <YAxis allowDecimals={false} width={40} {...axis} />
          <Tooltip labelFormatter={formatClock} contentStyle={tooltipStyle} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          {keys.map((c) => (
            <Area
              key={c.key}
              type="stepAfter"
              dataKey={c.key}
              name={c.label}
              stackId="1"
              stroke={c.color}
              fill={c.color}
              fillOpacity={0.25}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ActivityChart({ series }) {
  return (
    <div className="h-72 px-2 pb-2 pt-3">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 4, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="#f1f5f9" vertical={false} />
          <XAxis dataKey="time" tickFormatter={formatClock} minTickGap={48} {...axis} />
          <YAxis allowDecimals={false} width={40} {...axis} />
          <Tooltip labelFormatter={formatClock} contentStyle={tooltipStyle} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          <Line type="stepAfter" dataKey="plates" name="Plates tracked" stroke="#0284c7" dot={false} strokeWidth={2} isAnimationActive={false} />
          <Line type="stepAfter" dataKey="violations" name="Helmet violations" stroke="#e11d48" dot={false} strokeWidth={2} isAnimationActive={false} />
          <Line type="stepAfter" dataKey="pedestrians" name="Pedestrians" stroke="#d97706" dot={false} strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Analytics() {
  const [state, setState] = useState({ status: "loading", series: [], report: null, error: "", source: "backend", fileName: "" });
  const fileRef = useRef(null);

  const loadBackend = useCallback(async (signal) => {
    setState((s) => ({ ...s, status: "loading", error: "" }));
    try {
      const { series, report } = parseAnalyticsResponse(await getAnalytics(signal));
      setState({ status: "ready", series, report, error: "", source: "backend", fileName: "" });
    } catch (e) {
      if (e.name !== "AbortError") setState((s) => ({ ...s, status: "error", error: e.message }));
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadBackend(ctrl.signal);
    return () => ctrl.abort();
  }, [loadBackend]);

  const openFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { series, report } = parseTrafficLogText(String(reader.result));
        if (!series.length && !report) throw new Error("This file does not look like an IRIS traffic_log.csv.");
        setState({ status: "ready", series, report, error: "", source: "file", fileName: file.name });
      } catch (e) {
        setState((s) => ({ ...s, status: "error", error: e.message }));
      }
    };
    reader.readAsText(file);
  };

  const { status, series, report, error, source, fileName } = state;
  const last = series[series.length - 1];
  const kpis = useMemo(
    () => ({
      vehicles: report?.counts.total ?? last?.total ?? 0,
      plates: report?.plates.length ?? last?.plates ?? 0,
      violations: report?.violations.length ?? Math.max(0, ...series.map((p) => p.violations)),
      pedestrians: report?.pedestrians.total ?? last?.pedestrians ?? 0,
    }),
    [report, series, last],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Analytics</h1>
          <p className="mt-1 text-sm text-slate-500">
            {source === "file" ? (
              <>
                From file <span className="font-medium text-slate-700">{fileName}</span>
              </>
            ) : (
              "From the backend's traffic_log.csv (one row per second, plus the final report)."
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={FileUp} onClick={() => fileRef.current?.click()}>
            Open CSV
          </Button>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => loadBackend()} loading={status === "loading"}>
            {source === "file" ? "Back to backend log" : "Refresh"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              openFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {status === "error" && (
        <Alert
          tone="danger"
          title="Could not load analytics"
          action={
            <Button size="sm" variant="secondary" onClick={() => loadBackend()}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      {status === "loading" && !series.length && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-200/60" />
          ))}
        </div>
      )}

      {status === "ready" && !series.length && !report && (
        <Card>
          <EmptyState
            icon={BarChart3}
            title="No analytics yet"
            action={
              <Button onClick={() => fileRef.current?.click()} variant="secondary" icon={FileUp}>
                Open a CSV
              </Button>
            }
          >
            The backend writes traffic_log.csv while it analyses a video or stream. Run an analysis, then refresh.
          </EmptyState>
        </Card>
      )}

      {(series.length > 0 || report) && status !== "error" && (
        <>
          {!report && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Vehicles counted" value={kpis.vehicles} icon={Car} />
              <Stat label="Plates" value={kpis.plates} icon={ScanText} hint={report ? "read with OCR" : "tracked at last sample"} />
              <Stat label="Helmet violations" value={kpis.violations} icon={ShieldAlert} tone={kpis.violations ? "danger" : "neutral"} />
              <Stat label="Pedestrians" value={kpis.pedestrians} icon={Footprints} />
            </div>
          )}

          {series.length > 1 && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader title="Vehicles by class over time" subtitle={`${series.length} samples, one per second`} icon={Car} />
                <ClassMixChart series={series} />
              </Card>
              <Card>
                <CardHeader title="Plates, violations and pedestrians" subtitle="Values logged each second" icon={BarChart3} />
                <ActivityChart series={series} />
              </Card>
            </div>
          )}

          {report ? (
            <SessionReport report={report} title="Final session report" />
          ) : (
            <Alert tone="info" title="No final report in this log">
              The final report is written when a video file finishes. Live streams and interrupted runs only have the per-second log.
            </Alert>
          )}
        </>
      )}
    </div>
  );
}
