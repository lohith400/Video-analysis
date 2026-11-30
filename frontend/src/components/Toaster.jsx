import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

const ToastContext = createContext({ toast: () => {} });

const TONES = {
  success: { icon: CheckCircle2, bar: "bg-emerald-500", iconCls: "text-emerald-500" },
  error: { icon: XCircle, bar: "bg-red-500", iconCls: "text-red-500" },
  warning: { icon: AlertTriangle, bar: "bg-amber-500", iconCls: "text-amber-500" },
  info: { icon: Info, bar: "bg-sky-default", iconCls: "text-sky-default" },
};

/** App-wide notifications. toast({ title, description, tone, duration }) */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    ({ title, description, tone = "info", duration = 4500 }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((t) => [...t.slice(-3), { id, title, description, tone }]);
      timers.current.set(id, setTimeout(() => dismiss(id), duration));
      return id;
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-5 right-5 z-[100] flex w-[22rem] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5 pointer-events-none" aria-live="polite">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const tone = TONES[t.tone] || TONES.info;
            const Icon = tone.icon;
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.6}
                onDragEnd={(_, info) => Math.abs(info.offset.x) > 80 && dismiss(t.id)}
                role={t.tone === "error" ? "alert" : "status"}
                className="pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-2xl border border-sky-border/50 bg-white/90 p-3.5 pl-4 shadow-xl shadow-sky-default/10 backdrop-blur-xl cursor-grab active:cursor-grabbing"
              >
                <span className={`absolute left-0 top-0 h-full w-1 ${tone.bar}`} />
                <Icon className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${tone.iconCls}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-heading text-xs font-extrabold uppercase tracking-wide text-sky-dark">{t.title}</p>
                  {t.description && <div className="mt-0.5 text-[11px] leading-relaxed text-sky-dark/70">{t.description}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  className="rounded-lg p-0.5 text-sky-dark/40 transition-colors hover:bg-sky-surface/50 hover:text-sky-dark"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);
