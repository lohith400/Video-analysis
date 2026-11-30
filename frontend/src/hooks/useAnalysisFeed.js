import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { feedUrl } from "../lib/api";
import { buildReport, normalizeCounts } from "../lib/data";

// Video frames arrive many times per second. They live in a tiny external store so
// only the video panel re-renders on each frame, not the whole dashboard.
function createFrameStore() {
  let frame = null;
  const listeners = new Set();
  return {
    get: () => frame,
    set(next) {
      frame = next;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
export const frameStore = createFrameStore();
export const useFrame = () => useSyncExternalStore(frameStore.subscribe, frameStore.get);

const EMPTY = {
  fps: 0,
  source: "",
  mode: "video",
  running: false,
  videoDone: false,
  counts: normalizeCounts({}),
  plates: [],
  violations: [],
  twoWheelers: [],
  pedestrians: { total: 0, males: 0, females: 0, children: 0, unknown: 0 },
  report: null,
  timeline: [],
  startedAt: null,
  lastMessageAt: null,
};

const UI_UPDATE_MS = 250; // data panels refresh at most 4x per second
const MAX_BACKOFF_MS = 15000;

/**
 * Subscribes to the backend's /video-feed WebSocket.
 * The backend sends the full cumulative lists on every message, so state is replaced, not merged.
 */
export function useAnalysisFeed() {
  const [conn, setConn] = useState("connecting"); // connecting | open | reconnecting
  const [data, setData] = useState(EMPTY);
  const [frozen, setFrozen] = useState(false);

  const frozenRef = useRef(false);
  const latestRef = useRef(null);
  const flushTimer = useRef(null);
  const wsRef = useRef(null);
  const retryRef = useRef({ attempt: 0, timer: null });
  const sessionRef = useRef({ startedAt: null, timeline: [], lastSecond: -1, wasRunning: false });

  const flush = useCallback(() => {
    flushTimer.current = null;
    const msg = latestRef.current;
    if (!msg || frozenRef.current) return;
    const s = sessionRef.current;
    const now = Date.now();

    // a new run started: reset the timeline
    if (msg.running && !s.wasRunning) {
      s.startedAt = now;
      s.timeline = [];
      s.lastSecond = -1;
    }
    s.wasRunning = !!msg.running;

    const counts = normalizeCounts(msg.counts);
    if (msg.running && s.startedAt) {
      const sec = Math.floor((now - s.startedAt) / 1000);
      if (sec !== s.lastSecond) {
        s.lastSecond = sec;
        s.timeline = [...s.timeline.slice(-599), { t: sec, total: counts.total, fps: msg.fps || 0 }];
      }
    }

    const summary = msg.video_done && msg.video_summary ? msg.video_summary : null;
    setData({
      fps: msg.fps || 0,
      source: msg.source || "",
      mode: msg.mode || "video",
      running: !!msg.running,
      videoDone: !!msg.video_done,
      counts: summary ? normalizeCounts(summary.counts) : counts,
      plates: (summary?.plates ?? msg.plates) || [],
      violations: (summary?.violations ?? msg.violations) || [],
      twoWheelers: (summary?.two_wheeler_statuses ?? msg.two_wheeler_statuses) || [],
      pedestrians: { ...EMPTY.pedestrians, ...((summary?.pedestrians ?? msg.pedestrians) || {}) },
      report: summary
        ? buildReport({
            counts: summary.counts,
            plates: summary.plates,
            twoWheelers: summary.two_wheeler_statuses,
            pedestrians: summary.pedestrians,
            perVehicle: summary.per_vehicle,
            violations: summary.violations,
          })
        : null,
      timeline: s.timeline,
      startedAt: s.startedAt,
      lastMessageAt: now,
    });
  }, []);

  const connect = useCallback(() => {
    clearTimeout(retryRef.current.timer);
    if (wsRef.current && wsRef.current.readyState < 2) wsRef.current.close();
    const ws = new WebSocket(feedUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      retryRef.current.attempt = 0;
      setConn("open");
    };
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.frame && !frozenRef.current) frameStore.set(msg.frame);
      latestRef.current = msg;
      if (!flushTimer.current) flushTimer.current = setTimeout(flush, UI_UPDATE_MS);
    };
    ws.onclose = (event) => {
      if (wsRef.current !== ws) return; // replaced by a newer socket
      setConn(event.code === 4401 ? "unauthorized" : "reconnecting");
      if (event.code === 4401) return;
      const attempt = ++retryRef.current.attempt;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempt - 1, 4));
      retryRef.current.timer = setTimeout(connect, delay);
    };
  }, [flush]);

  useEffect(() => {
    connect();
    const retry = retryRef.current;
    return () => {
      clearTimeout(retry.timer);
      clearTimeout(flushTimer.current);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [connect]);

  const toggleFreeze = useCallback(() => {
    frozenRef.current = !frozenRef.current;
    setFrozen(frozenRef.current);
    if (!frozenRef.current) flush();
  }, [flush]);

  /** Clear the dashboard after the user stops a run. */
  const reset = useCallback(() => {
    latestRef.current = null;
    sessionRef.current = { startedAt: null, timeline: [], lastSecond: -1, wasRunning: false };
    frameStore.set(null);
    setData(EMPTY);
  }, []);

  const reconnect = useCallback(() => {
    retryRef.current.attempt = 0;
    setConn("connecting");
    connect();
  }, [connect]);

  return { conn, data, frozen, toggleFreeze, reset, reconnect };
}
