// Pure helpers that turn backend payloads into the shapes the UI renders.
// Kept free of React so they can be unit-tested (see data.test.js).

export const VEHICLE_CLASSES = [
  { key: "car", label: "Cars", color: "#0284c7" },
  { key: "two_wheeler", label: "Two-wheelers", color: "#7c3aed" },
  { key: "auto", label: "Auto-rickshaws", color: "#d97706" },
  { key: "bus", label: "Buses", color: "#059669" },
  { key: "truck", label: "Trucks", color: "#475569" },
  { key: "bicycle", label: "Bicycles", color: "#db2777" },
  { key: "other", label: "Other", color: "#94a3b8" },
];

const CLASS_ALIASES = {
  car: "car",
  "bike/motorcycle": "two_wheeler",
  motorcycle: "two_wheeler",
  motorcycles: "two_wheeler",
  scooter: "two_wheeler",
  scooters: "two_wheeler",
  two_wheeler: "two_wheeler",
  "auto rickshaw": "auto",
  "auto-rickshaw": "auto",
  auto_rickshaw: "auto",
  auto_rickshaws: "auto",
  auto: "auto",
  bus: "bus",
  buses: "bus",
  truck: "truck",
  trucks: "truck",
  bicycle: "bicycle",
  bicycles: "bicycle",
  cars: "car",
  van: "other",
  others: "other",
  other: "other",
};

/** Map a backend class name ("Bike/Motorcycle", "Auto Rickshaw", ...) to a UI class key. */
export function classKey(name) {
  return (
    CLASS_ALIASES[
      String(name ?? "")
        .trim()
        .toLowerCase()
    ] ?? "other"
  );
}

export function classLabel(name) {
  const key = classKey(name);
  return VEHICLE_CLASSES.find((c) => c.key === key)?.label.replace(/s$/, "") ?? "Other";
}

/** Backend counts {"Car": 3, "Bike/Motorcycle": 5, "total": 8} -> {car: 3, two_wheeler: 5, ..., total: 8}. */
export function normalizeCounts(raw) {
  const out = Object.fromEntries(VEHICLE_CLASSES.map((c) => [c.key, 0]));
  let summed = 0;
  for (const [name, value] of Object.entries(raw || {})) {
    if (String(name).toLowerCase() === "total") continue;
    const n = Number(value) || 0;
    out[classKey(name)] += n;
    summed += n;
  }
  const total = Number(raw?.total);
  out.total = Number.isFinite(total) && total > 0 ? total : summed;
  return out;
}

/** "no_helmet", "No Helmet", "NO_HELMET" -> "no_helmet"; also helmet / unknown / none. */
export function helmetState(value) {
  const v = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!v || v === "none" || v === "n/a" || v === "no_pillion") return "none";
  if (v.includes("no_helmet") || v === "without_helmet" || v === "bare_head") return "no_helmet";
  if (v.includes("helmet")) return "helmet";
  return "unknown";
}

export function isViolation(tw) {
  if (tw?.has_violation === true) return true;
  if (
    String(tw?.verdict ?? "")
      .toUpperCase()
      .includes("VIOLATION")
  )
    return true;
  return helmetState(tw?.rider_helmet) === "no_helmet" || helmetState(tw?.pillion_helmet) === "no_helmet";
}

const PLATE_RE = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/;

/** "KA05NF9274" -> "KA 05 NF 9274" for display; leaves non-matching text alone. */
export function formatPlate(plate) {
  const p = String(plate ?? "")
    .toUpperCase()
    .replace(/\s+/g, "");
  const m = p.match(PLATE_RE);
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(" ") : p;
}

export function hasPlate(plate) {
  const p = String(plate ?? "")
    .trim()
    .toLowerCase();
  return !!p && p !== "not detected" && p !== "none" && p !== "unknown";
}

/** Parse "94.3%", 94.3, "0.943" into a 0-100 number, or null. */
export function confidencePct(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = parseFloat(String(value).replace("%", ""));
  if (!Number.isFinite(n)) return null;
  return n <= 1 ? Math.round(n * 1000) / 10 : Math.round(n * 10) / 10;
}

/** Merge incoming rows into previous rows by key; later values win; keeps insertion order. */
export function mergeBy(prev, incoming, keyOf, limit = 500) {
  if (!Array.isArray(incoming) || incoming.length === 0) return prev;
  const map = new Map(prev.map((row) => [keyOf(row), row]));
  for (const row of incoming) {
    const k = keyOf(row);
    map.set(k, { ...(map.get(k) || {}), ...row });
  }
  const rows = Array.from(map.values());
  return rows.length > limit ? rows.slice(-limit) : rows;
}

export const plateKey = (p) => (typeof p === "string" ? p : `${p.track_id ?? ""}|${p.plate ?? ""}`);
export const trackKey = (r) => String(r.track_id);
export const violationKey = (v) => `${v.track_id}|${v.violation_type}`;

/** Normalised session report used by the report view and the CSV export. */
export function buildReport({ counts, plates, twoWheelers, pedestrians, perVehicle, violations, generatedAt }) {
  const tw = (twoWheelers || []).map((t) => ({ ...t, violation: isViolation(t) }));
  return {
    generatedAt: generatedAt || new Date().toISOString(),
    counts: counts?.total !== undefined && "two_wheeler" in counts ? counts : normalizeCounts(counts),
    plates: (plates || []).filter((p) => hasPlate(typeof p === "string" ? p : p.plate)),
    twoWheelers: tw,
    pedestrians: {
      total: 0,
      males: 0,
      females: 0,
      children: 0,
      unknown: 0,
      ...(pedestrians || {}),
    },
    perVehicle: perVehicle || [],
    violations: violations?.length ? violations : tw.filter((t) => t.violation),
  };
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvRow = (cells) => cells.map(csvCell).join(",");

/** CSV in the same section layout as the backend's FINAL SESSION REPORT. */
export function reportToCsv(report) {
  const lines = ["===== FINAL SESSION REPORT =====", csvRow(["generated_at", report.generatedAt]), ""];
  lines.push("-- Vehicle counts by class --", "vehicle_class,count");
  for (const c of VEHICLE_CLASSES) lines.push(csvRow([c.label, report.counts[c.key] ?? 0]));
  lines.push(csvRow(["TOTAL", report.counts.total ?? 0]), "");
  lines.push("-- Humans detected --", "category,count");
  for (const k of ["total", "males", "females", "children", "unknown"]) lines.push(csvRow([k, report.pedestrians[k] ?? 0]));
  lines.push("");
  lines.push("-- Recognized license plates detail --", "track_id,vehicle_class,plate_number,confidence");
  for (const p of report.plates) {
    const conf = confidencePct(p.confidence);
    lines.push(csvRow([p.track_id ?? "", p.vehicle_class ?? "", p.plate, conf === null ? "" : `${conf}%`]));
  }
  lines.push("");
  lines.push("-- Two-wheeler helmet compliance detail --", "track_id,vehicle_class,plate_number,rider_helmet,pillion_helmet,verdict");
  for (const t of report.twoWheelers) {
    lines.push(
      csvRow([
        t.track_id,
        t.vehicle_class ?? "Bike/Motorcycle",
        t.plate ?? "not detected",
        helmetState(t.rider_helmet),
        helmetState(t.pillion_helmet),
        t.violation ? "VIOLATION" : "COMPLIANT",
      ]),
    );
  }
  if (report.perVehicle.length) {
    lines.push("", "-- Per-vehicle detail (every vehicle counted this run) --", "track_id,vehicle_class,plate_number,helmet_status");
    for (const v of report.perVehicle) lines.push(csvRow([v.track_id, v.vehicle_class, v.plate, v.helmet_status ?? ""]));
  }
  return lines.join("\n") + "\n";
}

export function downloadText(filename, text, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Epoch ms, epoch s, or ISO string -> "14:05:09"; "" when unknown. */
export function formatClock(ts) {
  if (ts === null || ts === undefined || ts === "") return "";
  let d;
  if (typeof ts === "number") d = new Date(ts < 1e12 ? ts * 1000 : ts);
  else if (/^\d+(\.\d+)?$/.test(String(ts))) return formatClock(Number(ts));
  else d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleTimeString([], { hour12: false });
}
