import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  Camera,
  CornerDownLeft,
  Download,
  Expand,
  FileText,
  Keyboard,
  Pause,
  Radio,
  Search,
  Square,
  UploadCloud,
} from "lucide-react";
import { runCommand, useHotkeys } from "../hooks/useHotkeys";
import { SHORTCUTS } from "../lib/shortcuts";

function Kbd({ children }) {
  return (
    <kbd className="min-w-[1.5rem] rounded-md border border-sky-border/70 bg-white px-1.5 py-0.5 text-center font-mono text-[10px] font-bold text-sky-dark shadow-[0_1px_0_#BAE6FD]">
      {children}
    </kbd>
  );
}

function Overlay({ onClose, children, label }) {
  return (
    <motion.div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-sky-dark/20 px-4 pt-[12vh] backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <motion.div
        initial={{ opacity: 0, y: -12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ type: "spring", stiffness: 420, damping: 32 }}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-sky-border/60 bg-white/95 shadow-2xl shadow-sky-default/20 backdrop-blur-xl"
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

export function ShortcutsDialog({ open, onClose }) {
  useHotkeys({ Escape: onClose }, open);
  return (
    <AnimatePresence>
      {open && (
        <Overlay onClose={onClose} label="Keyboard shortcuts">
          <div className="flex items-center gap-2 border-b border-sky-border/40 px-5 py-3.5">
            <Keyboard className="h-4 w-4 text-sky-default" />
            <h2 className="font-heading text-sm font-extrabold uppercase tracking-wide text-sky-dark">Keyboard shortcuts</h2>
          </div>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto px-5 py-4">
            {SHORTCUTS.map((g) => (
              <div key={g.group}>
                <p className="mb-2 font-heading text-[10px] font-extrabold uppercase tracking-widest text-sky-default">{g.group}</p>
                <ul className="space-y-1.5">
                  {g.items.map((it) => (
                    <li key={it.label} className="flex items-center justify-between gap-3 text-xs text-sky-dark/80">
                      <span>{it.label}</span>
                      <span className="flex shrink-0 gap-1">
                        {it.keys.map((k) => (
                          <Kbd key={k}>{k}</Kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Overlay>
      )}
    </AnimatePresence>
  );
}

export default function CommandPalette({ open, onClose, onShowShortcuts }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);

  const commands = useMemo(() => {
    const onLive = pathname === "/live";
    const go = (to) => () => navigate(to);
    const live = (name) => () => (onLive ? runCommand(name) : (navigate("/live"), setTimeout(() => runCommand(name), 400)));
    return [
      { id: "nav-upload", group: "Navigate", label: "Upload Control", hint: "Start a new analysis", icon: UploadCloud, run: go("/") },
      { id: "nav-live", group: "Navigate", label: "Live Command Center", hint: "Watch the running pipeline", icon: Radio, run: go("/live") },
      { id: "nav-analytics", group: "Navigate", label: "Intelligence Analytics", hint: "Charts, logs and recent sessions", icon: BarChart3, run: go("/analytics") },
      { id: "export", group: "Live actions", label: "Export session CSV", icon: Download, run: live("export") },
      { id: "snapshot", group: "Live actions", label: "Save frame snapshot", icon: Camera, run: live("snapshot") },
      { id: "fullscreen", group: "Live actions", label: "Video fullscreen", icon: Expand, run: live("fullscreen") },
      { id: "pause", group: "Live actions", label: "Pause / resume dashboard", icon: Pause, run: live("pause") },
      { id: "report", group: "Live actions", label: "Open session report", icon: FileText, run: live("report") },
      { id: "stop", group: "Live actions", label: "Stop the analysis", icon: Square, danger: true, run: live("stop") },
      { id: "help", group: "Help", label: "Keyboard shortcuts", icon: Keyboard, run: onShowShortcuts },
    ];
  }, [navigate, pathname, onShowShortcuts]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands
      .map((c) => {
        const hay = `${c.label} ${c.hint || ""} ${c.group}`.toLowerCase();
        let score = hay.includes(q) ? 2 : 0;
        if (!score) {
          // subsequence match: "exp csv" -> "Export session CSV"
          let i = 0;
          for (const ch of hay) if (ch === q.replace(/\s/g, "")[i]) i++;
          score = i === q.replace(/\s/g, "").length ? 1 : 0;
        }
        return { c, score };
      })
      .filter((r) => r.score)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.c);
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);
  useEffect(() => setIndex(0), [query]);

  const execute = (cmd) => {
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(results[index]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  let lastGroup = null;
  return (
    <AnimatePresence>
      {open && (
        <Overlay onClose={onClose} label="Command palette">
          <div className="flex items-center gap-2.5 border-b border-sky-border/40 px-4">
            <Search className="h-4 w-4 text-sky-default" aria-hidden />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type a command or page…"
              className="h-12 flex-1 bg-transparent text-sm text-sky-dark placeholder:text-sky-dark/40 focus:outline-none"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-list"
              aria-activedescendant={results[index] ? `cmd-${results[index].id}` : undefined}
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul id="command-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
            {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-sky-dark/50">No matching commands</li>}
            {results.map((c, i) => {
              const header = c.group !== lastGroup ? c.group : null;
              lastGroup = c.group;
              const Icon = c.icon;
              const active = i === index;
              return (
                <li key={c.id}>
                  {header && <p className="px-3 pb-1 pt-2 font-heading text-[9px] font-extrabold uppercase tracking-widest text-sky-dark/40">{header}</p>}
                  <button
                    id={`cmd-${c.id}`}
                    role="option"
                    aria-selected={active}
                    type="button"
                    onMouseMove={() => setIndex(i)}
                    onClick={() => execute(c)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active ? "bg-sky-default text-white shadow-md shadow-sky-default/20" : "text-sky-dark hover:bg-sky-surface/40"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : c.danger ? "text-red-500" : "text-sky-default"}`} aria-hidden />
                    <span className="flex-1">
                      <span className="block text-xs font-bold">{c.label}</span>
                      {c.hint && <span className={`block text-[10px] ${active ? "text-white/75" : "text-sky-dark/50"}`}>{c.hint}</span>}
                    </span>
                    {active && <CornerDownLeft className="h-3.5 w-3.5 text-white/80" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t border-sky-border/40 bg-sky-lightest/60 px-4 py-2 text-[10px] text-sky-dark/50">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> navigate <Kbd>↵</Kbd> run
            </span>
            <span>
              <Kbd>?</Kbd> all shortcuts
            </span>
          </div>
        </Overlay>
      )}
    </AnimatePresence>
  );
}
