import { motion } from "framer-motion";

/** Top row of headline numbers. Each tile: emoji, value, label, optional sub-line and tone. */
export default function KpiStrip({ items }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {items.map((it) => (
        <div
          key={it.label}
          className={`glass-card relative overflow-hidden rounded-2xl bg-white/60 px-4 py-3 shadow-sm ${it.tone === "alert" ? "ring-1 ring-red-300" : ""}`}
        >
          <span className={`absolute inset-y-0 left-0 w-1 ${it.tone === "alert" ? "bg-red-500" : it.tone === "good" ? "bg-emerald-500" : "bg-sky"}`} />
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-dark/55">{it.label}</span>
            <span className="text-base leading-none" aria-hidden>
              {it.emoji}
            </span>
          </div>
          <motion.div
            key={String(it.value)}
            initial={{ opacity: 0.4, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            className={`mt-1 font-heading text-2xl font-bold tabular-nums ${it.tone === "alert" ? "text-red-600" : "text-sky-dark"}`}
          >
            {it.value}
          </motion.div>
          <div className="truncate text-[10px] text-sky-dark/45">{it.sub ?? " "}</div>
        </div>
      ))}
    </div>
  );
}
