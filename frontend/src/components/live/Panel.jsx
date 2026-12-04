import { useState } from "react";
import { evidenceUrl, formatPlateSafe } from "./format";

/** Card shell used by every live panel: icon, title, subtitle, and an optional right-side slot. */
export function Panel({ icon, title, subtitle, right, children, className = "", bodyClassName = "" }) {
  return (
    <section className={`glass-card rounded-2xl bg-white/55 shadow-sm ${className}`}>
      <header className="flex items-start justify-between gap-3 border-b border-sky-border/40 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky/10 text-base leading-none text-sky">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h3 className="truncate font-heading text-[12px] font-bold uppercase tracking-wider text-sky-dark">{title}</h3>
            {subtitle && <p className="truncate text-[10px] text-sky-dark/50">{subtitle}</p>}
          </div>
        </div>
        {right}
      </header>
      <div className={`p-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function CountBadge({ value, tone = "sky" }) {
  const tones = {
    sky: "bg-sky/10 text-sky",
    red: "bg-red-500 text-white",
    green: "bg-emerald-500/10 text-emerald-700",
    muted: "bg-sky-border/40 text-sky-dark/50",
  };
  return <span className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${tones[tone]}`}>{value}</span>;
}

/** Indian HSRP-style number plate. */
export function HsrpPlate({ plate, size = "md" }) {
  const sizes = {
    sm: "text-[11px] px-2 py-0.5",
    md: "text-[15px] px-2.5 py-1",
    lg: "text-[19px] px-3 py-1.5",
  };
  return (
    <span className="inline-flex select-all items-stretch overflow-hidden rounded-md border-[1.5px] border-slate-900 bg-white shadow-sm">
      <span className="flex w-4 flex-col items-center justify-center bg-blue-700 text-[6px] font-bold leading-none text-white">
        <span>I</span>
        <span>N</span>
        <span>D</span>
      </span>
      <span className={`font-mono font-bold uppercase tracking-[0.12em] text-slate-900 ${sizes[size]}`}>{formatPlateSafe(plate)}</span>
    </span>
  );
}

/** Evidence crop from the backend; shows a neutral placeholder until it exists. */
export function EvidenceImage({ src, alt, className = "", placeholder = "No snapshot yet" }) {
  const [failed, setFailed] = useState(false);
  const url = evidenceUrl(src);
  if (!url || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-sky-lightest text-center text-[9px] font-medium uppercase tracking-wider text-sky-dark/35 ${className}`}
      >
        {placeholder}
      </div>
    );
  }
  return <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`bg-slate-900 object-cover ${className}`} />;
}

export function EmptyState({ icon, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-sky-border/70 bg-sky-lightest/60 px-4 py-6 text-center">
      {icon && <span className="text-xl leading-none opacity-70">{icon}</span>}
      <p className="text-[11px] font-semibold text-sky-dark/60">{title}</p>
      {hint && <p className="text-[10px] text-sky-dark/40">{hint}</p>}
    </div>
  );
}
