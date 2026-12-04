import { Panel, CountBadge } from "./Panel";
import { CLASS_META } from "../../lib/live";

/** Counted vehicles per class as horizontal bars. `counts` is the normalized shape from lib/data. */
export default function ClassBreakdown({ counts = {} }) {
  const total = counts.total || 0;
  const rows = Object.entries(CLASS_META)
    .map(([key, meta]) => ({ key, ...meta, value: counts[key] || 0 }))
    .filter((r) => r.value > 0 || ["car", "two_wheeler", "auto"].includes(r.key));

  return (
    <Panel icon="📊" title="Vehicle mix" subtitle="Counted vehicles by class" right={<CountBadge value={`${total} total`} tone={total ? "sky" : "muted"} />}>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => {
          const pct = total ? Math.round((r.value / total) * 100) : 0;
          return (
            <li key={r.key} className="flex items-center gap-3">
              <span className="w-6 text-center text-lg leading-none" aria-hidden>
                {r.emoji}
              </span>
              <div className="flex-1">
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="font-medium text-sky-dark">{r.label}</span>
                  <span className="font-mono tabular-nums text-sky-dark/60">
                    {r.value} <span className="text-sky-dark/35">· {pct}%</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-sky-border/40">
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, backgroundColor: r.color }} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
