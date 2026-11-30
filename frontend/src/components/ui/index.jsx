import { Loader2 } from "lucide-react";
import { formatPlate } from "../../lib/data";
import { cx } from "../../lib/cx";

export function Card({ className, children, ...rest }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white shadow-sm", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ title, subtitle, icon: Icon, actions, className }) {
  return (
    <div className={cx("flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3", className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />}
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

const BADGE_TONES = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  info: "bg-sky-50 text-sky-700 ring-sky-200",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function Badge({ tone = "neutral", children, className }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const DOT_TONES = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  neutral: "bg-slate-400",
  info: "bg-sky-500",
};

export function StatusDot({ tone = "neutral", pulse = false }) {
  return (
    <span className="relative inline-flex h-2 w-2" aria-hidden>
      {pulse && <span className={cx("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", DOT_TONES[tone])} />}
      <span className={cx("relative inline-flex h-2 w-2 rounded-full", DOT_TONES[tone])} />
    </span>
  );
}

const BUTTON_VARIANTS = {
  primary: "bg-sky-600 text-white hover:bg-sky-700 focus-visible:outline-sky-600 disabled:bg-slate-200 disabled:text-slate-400",
  secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline-sky-600 disabled:text-slate-300",
  danger:
    "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 focus-visible:outline-rose-600 disabled:border-slate-200 disabled:bg-white disabled:text-slate-300",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-sky-600 disabled:text-slate-300",
};

export function Button({ variant = "primary", size = "md", loading = false, icon: Icon, children, className, disabled, ...rest }) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3.5 text-sm",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : Icon && <Icon className="h-4 w-4" aria-hidden />}
      {children}
    </button>
  );
}

export function Stat({ label, value, hint, tone = "neutral", icon: Icon }) {
  const valueTone = { neutral: "text-slate-900", danger: "text-rose-600", success: "text-emerald-600", info: "text-sky-700" }[tone];
  return (
    <Card className="px-4 py-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        {Icon && <Icon className="h-4 w-4 text-slate-300" aria-hidden />}
      </div>
      <p className={cx("mt-1 text-2xl font-semibold tabular-nums", valueTone)}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {Icon && (
        <div className="mb-3 rounded-full bg-slate-100 p-2.5">
          <Icon className="h-5 w-5 text-slate-400" aria-hidden />
        </div>
      )}
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {children && <p className="mt-1 max-w-sm text-xs text-slate-500">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-slate-100 px-2">
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cx(
              "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              active ? "border-sky-600 text-sky-700" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span
                className={cx(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  t.alert && t.count > 0 ? "bg-rose-100 text-rose-700" : active ? "bg-sky-100 text-sky-700" : "bg-slate-100 text-slate-600",
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Number plate rendered like an Indian HSRP plate. */
export function Plate({ value }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded border border-slate-800 bg-white px-1.5 py-0.5 font-mono text-xs font-semibold tracking-wider text-slate-900 shadow-[inset_0_0_0_1px_#fff]">
      <span className="mr-1 rounded-sm bg-blue-700 px-0.5 text-[8px] font-bold leading-3 text-white">IND</span>
      {formatPlate(value)}
    </span>
  );
}

export function Progress({ value }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-sky-600 transition-[width] duration-200" style={{ width: `${value}%` }} />
    </div>
  );
}

export function Alert({ tone = "danger", title, children, action }) {
  const tones = {
    danger: "border-rose-200 bg-rose-50 text-rose-800",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    info: "border-sky-200 bg-sky-50 text-sky-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  };
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx("flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm", tones[tone])}
    >
      <div>
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cx(title && "mt-0.5", "text-xs opacity-90")}>{children}</div>}
      </div>
      {action}
    </div>
  );
}
