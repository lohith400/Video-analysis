import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Copy, Search } from "lucide-react";
import { Panel, CountBadge, EmptyState, EvidenceImage, HsrpPlate } from "./Panel";
import { classMeta, platesForDisplay } from "../../lib/live";
import { confidencePct } from "../../lib/data";
import { useToast } from "../Toaster";

function ConfidenceBar({ value }) {
  const pct = confidencePct(value);
  if (pct === null) return <span className="text-[10px] text-sky-dark/40">—</span>;
  const color = pct >= 85 ? "bg-emerald-500" : pct >= 65 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-sky-border/50">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono text-[10px] tabular-nums text-sky-dark/70">{Math.round(pct)}%</span>
    </div>
  );
}

/** Live wall of recognised plates: plate close-up from the frame, HSRP-style text, vehicle and confidence. */
export default function PlateWall({ plates = [], compact = false }) {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const list = useMemo(() => platesForDisplay(plates), [plates]);
  const shown = useMemo(() => {
    const q = query.trim().toUpperCase().replace(/\s+/g, "");
    if (!q) return list;
    return list.filter((p) => String(p.plate).toUpperCase().includes(q) || String(p.track_id).includes(q));
  }, [list, query]);

  const copy = (plate) => {
    navigator.clipboard?.writeText(plate).then(
      () => toast({ title: "Plate copied", description: plate, tone: "success", duration: 2500 }),
      () => {},
    );
  };

  return (
    <Panel
      icon="🔢"
      title="Number plate recognition"
      subtitle="ANPR · close-up taken from the frame where the plate was read"
      right={<CountBadge value={`${list.length} read`} tone={list.length ? "sky" : "muted"} />}
    >
      <label className="mb-3 flex items-center gap-2 rounded-xl border border-sky-border/60 bg-white/70 px-3 py-1.5">
        <Search className="h-3.5 w-3.5 text-sky-dark/40" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search plate or track ID"
          className="w-full bg-transparent text-[12px] text-sky-dark placeholder:text-sky-dark/35 focus:outline-none"
        />
      </label>

      {shown.length === 0 ? (
        <EmptyState
          icon="🔍"
          title={list.length ? "No plate matches your search" : "Waiting for the first readable plate"}
          hint={list.length ? null : "Plates appear here as soon as a vehicle's plate is read."}
        />
      ) : (
        <div className={`custom-scrollbar flex flex-col gap-2 overflow-y-auto pr-1 ${compact ? "max-h-[360px]" : "max-h-[520px]"}`}>
          <AnimatePresence initial={false}>
            {shown.map((p) => {
              const meta = classMeta(p.vehicle_class);
              return (
                <motion.div
                  layout
                  key={p.track_id ?? p.plate}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="group flex items-center gap-3 rounded-xl border border-sky-border/50 bg-white/80 p-2 transition-colors hover:border-sky/50"
                >
                  <EvidenceImage src={p.crop} alt={`Plate ${p.plate}`} className="h-12 w-24 shrink-0 rounded-lg !object-contain" placeholder="No crop" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <HsrpPlate plate={p.plate} size="md" />
                      {p.counted && (
                        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-700">
                          Counted
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-[10px] text-sky-dark/60">
                      <span>
                        {meta.emoji} {meta.label}
                      </span>
                      <span className="font-mono">#{p.track_id}</span>
                      <ConfidenceBar value={p.confidence} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(p.plate)}
                    title="Copy plate"
                    aria-label={`Copy plate ${p.plate}`}
                    className="rounded-lg p-1.5 text-sky-dark/40 opacity-0 transition hover:bg-sky hover:text-white group-hover:opacity-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </Panel>
  );
}
