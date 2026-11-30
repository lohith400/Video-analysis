// Finished session reports kept in this browser (localStorage), newest first.
const KEY = "iris.sessionHistory.v1";
const MAX = 15;

export function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** Content fingerprint: the backend summary has no id, so identical results = same session. */
export function fingerprint(report) {
  const plates = (report?.plates || []).map((p) => (typeof p === "string" ? p : `${p.track_id}:${p.plate}`)).join(",");
  return JSON.stringify([report?.vehicleCounts, plates, (report?.twoWheelers || []).length, (report?.perVehicle || []).length]);
}

/**
 * Save a report, newest first. Returns { history, saved }; saved is false when the newest
 * entry is the same session (same generatedAt or same content), e.g. after a page reload.
 */
export function saveSession(report, meta = {}) {
  const current = loadHistory();
  if (!report) return { history: current, saved: false };
  const fp = fingerprint(report);
  if (current[0] && current[0].fp === fp) return { history: current, saved: false };
  const id = String(report.generatedAt || Date.now());
  const entry = { id, fp, savedAt: new Date().toISOString(), meta, report };
  const next = [entry, ...current.filter((e) => e.id !== id)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: history is a convenience, ignore */
  }
  return { history: next, saved: true };
}

export function removeSession(id) {
  const next = loadHistory().filter((e) => e.id !== id);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}
