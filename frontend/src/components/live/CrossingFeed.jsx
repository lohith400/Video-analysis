import { AnimatePresence, motion } from "framer-motion";
import { Panel, CountBadge, EmptyState, HsrpPlate } from "./Panel";
import { classMeta, directionLabel, formatVideoTime } from "../../lib/live";
import { hasPlate } from "../../lib/data";

/** Newest-first log of vehicles crossing the counting line. */
export default function CrossingFeed({ crossings = [], total = 0 }) {
  return (
    <Panel
      icon="🚦"
      title="Line crossings"
      subtitle="Each vehicle is counted once, when it crosses the counting line"
      right={<CountBadge value={`${total} counted`} tone={total ? "sky" : "muted"} />}
    >
      {crossings.length === 0 ? (
        <EmptyState icon="🚦" title="No vehicle has crossed the line yet" />
      ) : (
        <ol className="custom-scrollbar flex max-h-[300px] flex-col gap-1.5 overflow-y-auto pr-1">
          <AnimatePresence initial={false}>
            {crossings.map((c) => {
              const meta = classMeta(c.vehicle_class);
              const dir = directionLabel(c.direction);
              return (
                <motion.li
                  key={c.track_id}
                  layout
                  initial={{ opacity: 0, x: -8, backgroundColor: "rgba(2,132,199,0.12)" }}
                  animate={{ opacity: 1, x: 0, backgroundColor: "rgba(255,255,255,0.7)" }}
                  transition={{ duration: 0.6 }}
                  className="flex items-center gap-3 rounded-xl border border-sky-border/40 px-3 py-2"
                >
                  <span className="w-11 shrink-0 font-mono text-[11px] tabular-nums text-sky-dark/55">
                    {c.video_time != null ? formatVideoTime(c.video_time) : new Date(c.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="text-lg leading-none" aria-hidden>
                    {meta.emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-semibold text-sky-dark">{meta.label}</div>
                    <div className="font-mono text-[10px] text-sky-dark/45">
                      #{c.track_id} · {dir.arrow} {dir.label}
                    </div>
                  </div>
                  {hasPlate(c.plate) ? <HsrpPlate plate={c.plate} size="sm" /> : <span className="text-[10px] text-sky-dark/35">no plate</span>}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}
    </Panel>
  );
}
