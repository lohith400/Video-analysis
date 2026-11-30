import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Bike, Car, Footprints, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { VEHICLE_CLASSES, classLabel, confidencePct, formatClock, formatDuration, hasPlate, helmetState, isViolation } from "../lib/data";
import { Badge, EmptyState, Plate } from "./ui";

/** Horizontal bars for vehicles counted per class. */
export function CountsBreakdown({ counts }) {
  const total = counts?.total || 0;
  return (
    <ul className="space-y-2.5 px-4 py-4">
      {VEHICLE_CLASSES.map((c) => {
        const n = counts?.[c.key] || 0;
        const pct = total ? (n / total) * 100 : 0;
        return (
          <li key={c.key} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-sm">
            <span className="truncate text-slate-600">{c.label}</span>
            <span className="h-2 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: c.color }} />
            </span>
            <span className="text-right font-medium tabular-nums text-slate-900">{n}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Confidence({ value }) {
  const pct = confidencePct(value);
  if (pct === null) return <span className="text-slate-400">—</span>;
  const tone = pct >= 80 ? "success" : pct >= 50 ? "warning" : "danger";
  return <Badge tone={tone}>{pct.toFixed(1)}%</Badge>;
}

function TableShell({ head, children, empty }) {
  return (
    <div className="max-h-[26rem] overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-medium text-slate-500">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-4 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="relative block">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 w-44 rounded-lg border border-slate-300 bg-white pl-8 pr-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
      />
    </label>
  );
}

export function PlatesTable({ plates }) {
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const list = (plates || []).map((p) => (typeof p === "string" ? { plate: p } : p)).filter((p) => hasPlate(p.plate));
    const needle = q.replace(/\s+/g, "").toUpperCase();
    return needle ? list.filter((p) => String(p.plate).toUpperCase().includes(needle)) : list;
  }, [plates, q]);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <p className="text-xs text-slate-500">
          {rows.length} plate{rows.length === 1 ? "" : "s"} read
        </p>
        <SearchBox value={q} onChange={setQ} placeholder="Search plate" />
      </div>
      <TableShell
        head={["Track", "Vehicle", "Plate", "Confidence", "Seen"]}
        empty={
          rows.length === 0 && (
            <EmptyState icon={Car} title={q ? "No matching plates" : "No plates read yet"}>
              {q ? "Try fewer characters." : "Plates appear here as soon as the OCR reads one."}
            </EmptyState>
          )
        }
      >
        {rows.map((p, i) => (
          <tr key={`${p.track_id}-${p.plate}-${i}`} className="hover:bg-slate-50">
            <td className="px-4 py-2 font-mono text-xs text-slate-500">#{p.track_id ?? "—"}</td>
            <td className="px-4 py-2 text-slate-700">{p.vehicle_class ? classLabel(p.vehicle_class) : "—"}</td>
            <td className="px-4 py-2">
              <Plate value={p.plate} />
            </td>
            <td className="px-4 py-2">
              <Confidence value={p.confidence} />
            </td>
            <td className="px-4 py-2 font-mono text-xs text-slate-500">{formatClock(p.timestamp) || "—"}</td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}

function HelmetBadge({ value, role }) {
  const s = helmetState(value);
  if (s === "none") return <span className="text-xs text-slate-400">{role === "pillion" ? "No pillion" : "—"}</span>;
  if (s === "helmet") return <Badge tone="success">Helmet</Badge>;
  if (s === "no_helmet") return <Badge tone="danger">No helmet</Badge>;
  return <Badge tone="neutral">Checking</Badge>;
}

export function TwoWheelerTable({ rows }) {
  const [onlyViolations, setOnlyViolations] = useState(false);
  const list = useMemo(() => {
    const all = (rows || []).map((r) => ({ ...r, violation: isViolation(r) }));
    return onlyViolations ? all.filter((r) => r.violation) : all;
  }, [rows, onlyViolations]);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <p className="text-xs text-slate-500">{(rows || []).length} two-wheelers checked</p>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={onlyViolations}
            onChange={(e) => setOnlyViolations(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          Violations only
        </label>
      </div>
      <TableShell
        head={["Track", "Plate", "Rider", "Pillion", "Verdict"]}
        empty={
          list.length === 0 && (
            <EmptyState icon={Bike} title={onlyViolations ? "No violations" : "No two-wheelers checked yet"}>
              {onlyViolations ? "Every checked rider wore a helmet." : "Helmet checks appear once a two-wheeler crosses the counting line."}
            </EmptyState>
          )
        }
      >
        {list.map((r) => (
          <tr key={r.track_id} className={r.violation ? "bg-rose-50/40" : "hover:bg-slate-50"}>
            <td className="px-4 py-2 font-mono text-xs text-slate-500">#{r.track_id}</td>
            <td className="px-4 py-2">{hasPlate(r.plate) ? <Plate value={r.plate} /> : <span className="text-xs text-slate-400">Not read</span>}</td>
            <td className="px-4 py-2">
              <HelmetBadge value={r.rider_helmet} role="rider" />
            </td>
            <td className="px-4 py-2">
              <HelmetBadge value={r.pillion_helmet} role="pillion" />
            </td>
            <td className="px-4 py-2">
              {r.violation ? (
                <Badge tone="danger">
                  <ShieldAlert className="h-3 w-3" aria-hidden /> Violation
                </Badge>
              ) : helmetState(r.rider_helmet) === "unknown" ? (
                <Badge tone="neutral">Pending</Badge>
              ) : (
                <Badge tone="success">
                  <ShieldCheck className="h-3 w-3" aria-hidden /> Compliant
                </Badge>
              )}
            </td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}

const VIOLATION_LABEL = { no_helmet_rider: "Rider without helmet", no_helmet_pillion: "Pillion without helmet" };

export function ViolationsList({ violations }) {
  if (!violations?.length) {
    return (
      <EmptyState icon={ShieldCheck} title="No helmet violations">
        Riders and pillions without a helmet are listed here with their plate.
      </EmptyState>
    );
  }
  return (
    <ul className="max-h-[26rem] divide-y divide-slate-100 overflow-auto">
      {violations.map((v, i) => (
        <li key={`${v.track_id}-${v.violation_type}-${i}`} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-rose-50 p-2 text-rose-600">
              <ShieldAlert className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-medium text-slate-900">{VIOLATION_LABEL[v.violation_type] ?? "Helmet violation"}</p>
              <p className="font-mono text-xs text-slate-500">
                Track #{v.track_id}
                {formatClock(v.timestamp) && ` · ${formatClock(v.timestamp)}`}
              </p>
            </div>
          </div>
          {hasPlate(v.plate) ? <Plate value={v.plate} /> : <span className="text-xs text-slate-400">Plate not read</span>}
        </li>
      ))}
    </ul>
  );
}

export function PedestrianSummary({ pedestrians }) {
  const p = pedestrians || {};
  const known = (p.males || 0) + (p.females || 0) + (p.children || 0);
  const items = [
    { label: "Men", value: p.males || 0, color: "#0284c7" },
    { label: "Women", value: p.females || 0, color: "#db2777" },
    { label: "Children", value: p.children || 0, color: "#d97706" },
    { label: "Not classified", value: p.unknown ?? Math.max(0, (p.total || 0) - known), color: "#94a3b8" },
  ];
  if (!p.total) {
    return (
      <EmptyState icon={Footprints} title="No pedestrians counted">
        People on the road who are not riding a vehicle are counted here.
      </EmptyState>
    );
  }
  return (
    <div className="px-4 py-4">
      <p className="text-3xl font-semibold tabular-nums text-slate-900">{p.total}</p>
      <p className="text-xs text-slate-500">pedestrians (riders and passengers excluded)</p>
      <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-slate-100">
        {items.map((it) => (
          <span key={it.label} style={{ width: `${(it.value / p.total) * 100}%`, backgroundColor: it.color }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 text-sm">
        {items.map((it) => (
          <li key={it.label} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
            <span className="flex items-center gap-2 text-slate-600">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: it.color }} />
              {it.label}
            </span>
            <span className="font-medium tabular-nums text-slate-900">{it.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PerVehicleTable({ rows }) {
  return (
    <TableShell head={["Track", "Vehicle", "Plate", "Helmet"]} empty={rows?.length === 0 && <EmptyState title="No vehicles in this report" />}>
      {(rows || []).map((r) => (
        <tr key={r.track_id} className="hover:bg-slate-50">
          <td className="px-4 py-2 font-mono text-xs text-slate-500">#{r.track_id}</td>
          <td className="px-4 py-2 text-slate-700">{classLabel(r.vehicle_class)}</td>
          <td className="px-4 py-2">{hasPlate(r.plate) ? <Plate value={r.plate} /> : <span className="text-xs text-slate-400">Not read</span>}</td>
          <td className="px-4 py-2 text-xs text-slate-600">{r.helmet_status && r.helmet_status !== "N/A" ? r.helmet_status : "—"}</td>
        </tr>
      ))}
    </TableShell>
  );
}

/** Cumulative vehicles counted over elapsed session time (sampled once a second from real messages). */
export function CountTimeline({ points, height = 160 }) {
  if (!points || points.length < 2) {
    return (
      <div className="flex items-center justify-center text-xs text-slate-400" style={{ height }}>
        Collecting data…
      </div>
    );
  }
  return (
    <div style={{ height }} className="px-2 pb-2 pt-3">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 12, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="countFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0284c7" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#0284c7" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#f1f5f9" vertical={false} />
          <XAxis dataKey="t" tickFormatter={formatDuration} tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} minTickGap={32} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={40} />
          <Tooltip
            labelFormatter={(t) => `Elapsed ${formatDuration(t)}`}
            formatter={(v) => [v, "Vehicles counted"]}
            contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }}
          />
          <Area type="stepAfter" dataKey="total" stroke="#0284c7" strokeWidth={2} fill="url(#countFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
