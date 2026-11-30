import { useEffect, useState } from "react";
import { api } from "../api";

/** Polls GET /health. Returns { status: "checking" | "online" | "offline", data }. */
export function useBackendHealth(intervalMs = 5000) {
  const [state, setState] = useState({ status: "checking", data: null });
  useEffect(() => {
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const res = await api.get(`/health`, { timeout: 4000 });
        if (alive) setState({ status: "online", data: res.data });
      } catch {
        if (alive) setState({ status: "offline", data: null });
      }
      if (alive) timer = setTimeout(poll, intervalMs);
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [intervalMs]);
  return state;
}
