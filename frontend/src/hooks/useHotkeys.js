import { useEffect, useRef } from "react";

const isTyping = (el) => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

/**
 * Keyboard shortcuts. map: { "mod+k": fn, "?": fn, " ": fn, f: fn }.
 * "mod" = Ctrl on Windows/Linux, Cmd on macOS. Plain keys are ignored while typing in a field.
 */
export function useHotkeys(map, enabled = true) {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const mod = e.ctrlKey || e.metaKey;
      const combo = mod ? `mod+${key}` : key;
      const fn = ref.current[combo] ?? (key === "?" || (e.shiftKey && key === "/") ? ref.current["?"] : undefined);
      if (!fn) return;
      if (!mod && isTyping(document.activeElement)) return;
      e.preventDefault();
      fn(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

/** Commands from the palette/shortcuts reach pages through one window event. */
export const COMMAND_EVENT = "iris:command";
export const runCommand = (name) => window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: name }));

export function useCommand(handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const on = (e) => ref.current[e.detail]?.();
    window.addEventListener(COMMAND_EVENT, on);
    return () => window.removeEventListener(COMMAND_EVENT, on);
  }, []);
}
