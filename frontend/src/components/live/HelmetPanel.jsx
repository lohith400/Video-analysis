import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Panel, CountBadge, EmptyState, EvidenceImage, HsrpPlate } from "./Panel";
import { helmetSummary, uniqueViolations } from "../../lib/live";
import { hasPlate, helmetState } from "../../lib/data";

function Stat({ label, value, tone }) {
  const color = tone === "red" ? "text-red-600" : tone === "green" ? "text-emerald-600" : "text-sky-dark";
  return (
    <div className="rounded-xl border border-sky-border/50 bg-white/70 px-3 py-2 text-center">
      <div className={`font-heading text-xl font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-[9px] font-semibold uppercase tracking-wider text-sky-dark/50">{label}</div>
    </div>
  );
}

function HeadChip({ role, state }) {
  if (state === "none") return null;
  const styles = {
    helmet: "bg-emerald-500/10 text-emerald-700 border-emerald-200",
    no_helmet: "bg-red-500/10 text-red-700 border-red-200",
    unknown: "bg-sky-border/30 text-sky-dark/60 border-sky-border/60",
  };
  const text = { helmet: "Helmet", no_helmet: "No helmet", unknown: "Checking" }[state];
  return (
    <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-semibold ${styles[state]}`}>
      {role}: {text}
    </span>
  );
}

function VerifyTag({ v }) {
  if (!v) return null;
  const verified = v.state === "verified";
  return (
    <span
      title={`${v.checks || 0} helmet checks`}
      className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${verified ? "bg-sky/10 text-sky" : "bg-amber-500/10 text-amber-700"}`}
    >
      {verified ? `✓ Verified · ${v.checks}` : `Checking · ${v.checks || 0}/3`}
    </span>
  );
}

/** Helmet compliance: summary, violation evidence cards, and the latest checked riders. */
export default function HelmetPanel({ twoWheelers = [], violations = [], activeIds = [] }) {
  const s = useMemo(() => helmetSummary(twoWheelers), [twoWheelers]);
  const viols = useMemo(() => uniqueViolations(violations), [violations]);
  const active = useMemo(() => new Set(activeIds.map(String)), [activeIds]);
  const recent = useMemo(() => [...twoWheelers].sort((a, b) => (Number(b.track_id) || 0) - (Number(a.track_id) || 0)).slice(0, 6), [twoWheelers]);

  return (
    <Panel
      icon="🪖"
      title="Helmet compliance"
      subtitle="Counted two-wheelers only · a verdict needs at least 3 agreeing checks"
      right={
        <CountBadge value={viols.length ? `${viols.length} violation${viols.length > 1 ? "s" : ""}` : "No violations"} tone={viols.length ? "red" : "green"} />
      }
    >
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Logged" value={s.checked} />
        <Stat label="Compliant" value={s.compliant} tone="green" />
        <Stat label="Violations" value={s.violations} tone={s.violations ? "red" : undefined} />
      </div>

      <div className="mt-3">
        <div className="mb-1 flex justify-between text-[10px] text-sky-dark/55">
          <span>Compliance rate</span>
          <span className="font-mono font-semibold tabular-nums">{s.complianceRate === null ? "—" : `${s.complianceRate}%`}</span>
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-sky-border/40">
          <div className="bg-emerald-500 transition-all duration-700" style={{ width: `${s.checked ? (s.compliant / s.checked) * 100 : 0}%` }} />
          <div className="bg-red-500 transition-all duration-700" style={{ width: `${s.checked ? (s.violations / s.checked) * 100 : 0}%` }} />
        </div>
      </div>

      <h4 className="mb-2 mt-4 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-dark/60">🚨 Violations</h4>
      {viols.length === 0 ? (
        <EmptyState icon="✅" title="All checked riders are wearing helmets" hint={s.checked ? null : "Two-wheelers are checked as they pass the camera."} />
      ) : (
        <div className="custom-scrollbar grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto pr-1">
          <AnimatePresence initial={false}>
            {viols.map((v) => (
              <motion.div
                key={`${v.track_id}-${v.role}`}
                layout
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="overflow-hidden rounded-xl border border-red-200 bg-white shadow-sm"
              >
                <div className="relative">
                  <EvidenceImage src={v.crop} alt={`No-helmet ${v.role}, track ${v.track_id}`} className="h-28 w-full" placeholder="Snapshot pending" />
                  <span className="absolute left-1.5 top-1.5 rounded-md bg-red-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                    No helmet · {v.role}
                  </span>
                  {active.has(String(v.track_id)) && (
                    <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-semibold text-red-600">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" /> In view
                    </span>
                  )}
                </div>
                {v.votes && (
                  <div className="px-2 pt-1.5 text-[9px] text-sky-dark/55">
                    Verified: {v.votes.no_helmet} of {v.votes.no_helmet + v.votes.helmet} checks show no helmet
                  </div>
                )}
                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  {hasPlate(v.plate) ? <HsrpPlate plate={v.plate} size="sm" /> : <span className="text-[10px] text-sky-dark/45">Plate not read</span>}
                  <span className="font-mono text-[10px] text-sky-dark/50">#{v.track_id}</span>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {recent.length > 0 && (
        <>
          <h4 className="mb-2 mt-4 text-[10px] font-semibold uppercase tracking-wider text-sky-dark/60">🏍️ Latest two-wheelers</h4>
          <ul className="flex flex-col gap-1.5">
            {recent.map((t) => (
              <li key={t.track_id} className="flex items-center justify-between gap-2 rounded-lg bg-white/70 px-2.5 py-1.5">
                <span className="font-mono text-[10px] text-sky-dark/60">#{t.track_id}</span>
                <div className="flex flex-1 flex-wrap gap-1">
                  <HeadChip role="Rider" state={helmetState(t.rider_helmet)} />
                  <HeadChip role="Pillion" state={helmetState(t.pillion_helmet)} />
                </div>
                <VerifyTag v={t.verification} />
                {hasPlate(t.plate) && <HsrpPlate plate={t.plate} size="sm" />}
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
