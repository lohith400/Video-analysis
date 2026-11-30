import { useEffect, useState } from "react";
import { getHealth } from "../lib/api";

/**
 * Polls GET /health. state: "checking" | "online" | "offline" | "unauthorized".
 * data: {device, models_loaded, ocr_available, analysis_running} when online.
 */
export function useHealth(intervalMs = 5000) {
  const [health, setHealth] = useState({ state: "checking", data: null, error: "" });

  useEffect(() => {
    let alive = true;
    let timer;
    const ctrl = new AbortController();
    const tick = async () => {
      try {
        const data = await getHealth(ctrl.signal);
        if (alive) setHealth({ state: "online", data, error: "" });
      } catch (err) {
        if (!alive || err.name === "AbortError") return;
        setHealth({ state: err.status === 401 ? "unauthorized" : "offline", data: null, error: err.message });
      }
      if (alive) timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [intervalMs]);

  return health;
}
