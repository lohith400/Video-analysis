// Helpers for the live monitoring page. Pure functions, unit-tested in live.test.js.
import { API_URL } from "../api";
import { classKey, hasPlate, helmetState, isViolation } from "./data";

/** One emoji per class, from the standard traffic set, plus a short label and accent colour. */
export const CLASS_META = {
  car: { emoji: "🚗", label: "Car", color: "#0284C7" },
  two_wheeler: { emoji: "🏍️", label: "Two-wheeler", color: "#7C3AED" },
  auto: { emoji: "🛺", label: "Auto-rickshaw", color: "#D97706" },
  bus: { emoji: "🚌", label: "Bus", color: "#059669" },
  truck: { emoji: "🚚", label: "Truck", color: "#475569" },
  bicycle: { emoji: "🚲", label: "Bicycle", color: "#DB2777" },
  other: { emoji: "🚙", label: "Other", color: "#94A3B8" },
};

export function classMeta(name) {
  return CLASS_META[classKey(name)] ?? CLASS_META.other;
}

/** Evidence paths from the backend ("/evidence/plate-12.jpg?v=2") -> absolute URL, or null. */
export function evidenceUrl(path) {
  if (!path || typeof path !== "string") return null;
  if (/^https?:\/\//.test(path)) return path;
  return `${API_URL.replace(/\/$/, "")}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** Seconds -> "m:ss" (or "h:mm:ss"). */
export function formatVideoTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

/** Helmet summary across checked two-wheelers. */
export function helmetSummary(twoWheelers = []) {
  let violations = 0;
  let compliant = 0;
  let pending = 0;
  for (const t of twoWheelers) {
    if (isViolation(t)) violations += 1;
    else if (helmetState(t.rider_helmet) === "helmet") compliant += 1;
    else pending += 1;
  }
  const decided = violations + compliant;
  return {
    checked: twoWheelers.length,
    violations,
    compliant,
    pending,
    complianceRate: decided ? Math.round((compliant / decided) * 100) : null,
  };
}

/** Readable plates only, counted vehicles first, then newest track first; one card per track. */
export function platesForDisplay(plates = []) {
  const byTrack = new Map();
  for (const p of plates) {
    if (!p || typeof p !== "object" || !hasPlate(p.plate)) continue;
    byTrack.set(String(p.track_id ?? p.plate), p);
  }
  return [...byTrack.values()].sort((a, b) => {
    if (!!b.counted !== !!a.counted) return b.counted ? 1 : -1;
    return (Number(b.track_id) || 0) - (Number(a.track_id) || 0);
  });
}

/** Unique violations (one per track + role), newest track first. */
export function uniqueViolations(violations = []) {
  const seen = new Map();
  for (const v of violations) {
    if (!v) continue;
    const role = v.role || (String(v.violation_type || "").includes("pillion") ? "Pillion" : "Rider");
    seen.set(`${v.track_id}|${role}`, { ...v, role });
  }
  return [...seen.values()].sort((a, b) => (Number(b.track_id) || 0) - (Number(a.track_id) || 0));
}

/** Direction label for a line crossing. */
export function directionLabel(direction) {
  const d = String(direction || "").toUpperCase();
  if (d === "INBOUND") return { arrow: "↓", label: "Inbound" };
  if (d === "OUTBOUND") return { arrow: "↑", label: "Outbound" };
  return { arrow: "↕", label: "Crossed" };
}

/** Progress of a video file in percent, or null for live streams. */
export function progressPct(progress) {
  const total = Number(progress?.total_frames) || 0;
  const frame = Number(progress?.frame) || 0;
  if (!total) return null;
  return Math.min(100, Math.round((frame / total) * 1000) / 10);
}
