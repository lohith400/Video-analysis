// Parser for backend/traffic_log.csv: a 1 Hz time series followed by an optional
// "===== FINAL SESSION REPORT =====" block of titled sections (see backend/csv_logger.py).
import { buildReport, normalizeCounts } from "./data";

/** Minimal RFC-4180 CSV parser -> array of rows (arrays of strings). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * GET /analytics returns csv.DictReader rows, so report lines arrive as dicts keyed by the
 * time-series header (extra cells under "null"). Rebuild the raw cell arrays from them.
 */
export function rowsFromAnalytics(dictRows) {
  if (!Array.isArray(dictRows) || dictRows.length === 0) return [];
  const header = Object.keys(dictRows[0]).filter((k) => k !== "null");
  const out = [header];
  for (const r of dictRows) {
    const cells = header.map((k) => (r[k] === null || r[k] === undefined ? "" : String(r[k])));
    if (Array.isArray(r.null)) cells.push(...r.null.map(String));
    while (cells.length && cells[cells.length - 1] === "") cells.pop();
    out.push(cells);
  }
  return out;
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const countItems = (v) => (!v || v === "none" ? 0 : String(v).split("|").filter(Boolean).length);

function seriesPoint(rec) {
  return {
    time: rec.timestamp,
    total: num(rec.total_vehicles),
    car: num(rec.cars),
    two_wheeler: num(rec.motorcycles) + num(rec.scooters),
    auto: num(rec.auto_rickshaws),
    bus: num(rec.buses),
    truck: num(rec.trucks),
    bicycle: num(rec.bicycles),
    plates: countItems(rec.plates_detected),
    violations: num(rec.helmet_violations),
    pedestrians: num(rec.pedestrians_detected),
  };
}

function parseReport(rows) {
  const sections = {};
  let generatedAt = "";
  let current = null;
  for (const cells of rows) {
    const first = (cells[0] ?? "").trim();
    if (!first && cells.length <= 1) {
      current = null;
      continue;
    }
    if (first === "generated_at") {
      generatedAt = cells[1] ?? "";
      continue;
    }
    const title = first.match(/^--\s*(.+?)\s*--$/);
    if (title) {
      current = { title: title[1].toLowerCase(), header: null, rows: [] };
      sections[current.title] = current;
      continue;
    }
    if (!current) continue;
    if (!current.header) current.header = cells.map((c) => c.trim());
    else current.rows.push(Object.fromEntries(current.header.map((h, i) => [h, (cells[i] ?? "").trim()])));
  }
  const find = (word) => Object.values(sections).find((s) => s.title.includes(word));
  const countsSec = find("vehicle counts");
  if (!countsSec) return null;

  const rawCounts = {};
  for (const r of countsSec.rows) {
    const name = r.vehicle_class;
    if (name === "TOTAL") rawCounts.total = num(r.count);
    else if (name) rawCounts[name] = num(r.count);
  }
  const humans = {};
  for (const r of find("humans")?.rows ?? []) humans[r.category] = num(r.count);

  const plates = (find("license plates")?.rows ?? []).map((r) => ({
    track_id: r.track_id,
    vehicle_class: r.vehicle_class,
    plate: r.plate_number,
    confidence: r.confidence,
  }));
  const twoWheelers = (find("two-wheeler")?.rows ?? []).map((r) => ({
    track_id: r.track_id,
    vehicle_class: r.vehicle_class,
    plate: r.plate_number,
    rider_helmet: r.rider_helmet,
    pillion_helmet: r.pillion_helmet,
    verdict: r.verdict,
  }));
  const perVehicle = (find("per-vehicle")?.rows ?? []).map((r) => ({
    track_id: r.track_id,
    vehicle_class: r.vehicle_class,
    plate: r.plate_number,
    helmet_status: r.helmet_status,
  }));

  return buildReport({
    counts: normalizeCounts(rawCounts),
    plates,
    twoWheelers,
    pedestrians: humans,
    perVehicle,
    generatedAt,
  });
}

/** rows: array of cell arrays, header first. Returns {series, report}. */
export function parseTrafficLogRows(rows) {
  const series = [];
  if (!rows.length) return { series, report: null };
  const header = rows[0].map((h) => h.trim());
  let i = 1;
  for (; i < rows.length; i++) {
    const cells = rows[i];
    const first = (cells[0] ?? "").trim();
    if (first.startsWith("=====")) break;
    if (!first) continue;
    series.push(seriesPoint(Object.fromEntries(header.map((h, j) => [h, cells[j]]))));
  }
  const report = i < rows.length ? parseReport(rows.slice(i + 1)) : null;
  return { series, report };
}

export const parseTrafficLogText = (text) => parseTrafficLogRows(parseCsv(text));
export const parseAnalyticsResponse = (data) => parseTrafficLogRows(rowsFromAnalytics(data?.rows ?? []));
