import { cx } from "../../lib/cx";
import { NavLink, Outlet } from "react-router-dom";
import { BarChart3, MonitorPlay, Upload } from "lucide-react";
import { useHealth } from "../../hooks/useHealth";
import { API_URL } from "../../lib/api";
import { StatusDot } from "../ui";

const NAV = [
  { to: "/", label: "New analysis", icon: Upload, end: true },
  { to: "/live", label: "Live monitor", icon: MonitorPlay },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
];

function BackendStatus() {
  const { state, data } = useHealth();
  const view = {
    checking: { tone: "neutral", text: "Checking backend…" },
    online: data?.analysis_running ? { tone: "success", text: "Analysis running", pulse: true } : { tone: "success", text: "Backend online" },
    offline: { tone: "danger", text: "Backend offline" },
    unauthorized: { tone: "warning", text: "API key rejected" },
  }[state];

  return (
    <div className="group relative">
      <button
        type="button"
        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        aria-describedby="backend-status-details"
      >
        <StatusDot tone={view.tone} pulse={view.pulse} />
        {view.text}
      </button>
      <div
        id="backend-status-details"
        role="tooltip"
        className="invisible absolute right-0 top-full z-30 mt-2 w-64 rounded-lg border border-slate-200 bg-white p-3 text-xs opacity-0 shadow-lg transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        <p className="mb-2 font-mono text-[11px] text-slate-500">{API_URL}</p>
        {state === "online" ? (
          <dl className="grid grid-cols-2 gap-y-1.5">
            <dt className="text-slate-500">Device</dt>
            <dd className="text-right font-medium uppercase text-slate-800">{data.device ?? "—"}</dd>
            <dt className="text-slate-500">Models</dt>
            <dd className="text-right font-medium text-slate-800">{data.models_loaded ? "Loaded" : "Not loaded"}</dd>
            <dt className="text-slate-500">Plate OCR</dt>
            <dd className="text-right font-medium text-slate-800">{data.ocr_available ? "Available" : "Unavailable"}</dd>
            <dt className="text-slate-500">Analysis</dt>
            <dd className="text-right font-medium text-slate-800">{data.analysis_running ? "Running" : "Idle"}</dd>
          </dl>
        ) : state === "unauthorized" ? (
          <p className="text-slate-600">Set VITE_API_KEY in the frontend to the backend&apos;s IRIS_API_KEY.</p>
        ) : (
          <p className="text-slate-600">
            Start the backend: <code className="rounded bg-slate-100 px-1">cd backend &amp;&amp; python server.py</code>
          </p>
        )}
      </div>
    </div>
  );
}

export default function AppShell() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-6 px-4 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold tracking-wider text-white">IR</span>
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-semibold text-slate-900">IRIS</span>
              <span className="block text-[11px] text-slate-500">Indian Road Intelligence System</span>
            </span>
          </NavLink>
          <nav aria-label="Main" className="flex flex-1 gap-1 overflow-x-auto">
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cx(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                    isActive ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
                  )
                }
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span className="hidden md:inline">{label}</span>
              </NavLink>
            ))}
          </nav>
          <BackendStatus />
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-screen-2xl flex-1 px-4 py-6 sm:px-6">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-slate-500 sm:px-6">
          <span>IRIS — vehicle counting, number-plate reading, helmet compliance and pedestrian analysis.</span>
          <span>All figures come from the connected backend.</span>
        </div>
      </footer>
    </div>
  );
}
