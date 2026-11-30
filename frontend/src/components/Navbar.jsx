import { NavLink } from "react-router-dom";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
import { useBackendHealth } from "../hooks/useBackendHealth";
import { MOD } from "../lib/shortcuts";

function BackendPill() {
  const { status, data } = useBackendHealth();
  const view =
    status === "online"
      ? data?.analysis_running
        ? { dot: "bg-emerald-500 live-pulse", text: "Pipeline running", cls: "text-emerald-700" }
        : { dot: "bg-emerald-500", text: "Backend online", cls: "text-emerald-700" }
      : status === "offline"
        ? { dot: "bg-red-500", text: "Backend offline", cls: "text-red-600" }
        : { dot: "bg-sky-border", text: "Connecting…", cls: "text-sky-dark/60" };
  const title =
    status === "online"
      ? `Device: ${String(data?.device || "?").toUpperCase()} · Models: ${data?.models_loaded ? "loaded" : "load on first run"} · OCR: ${data?.ocr_available ? "ready" : "starts on first run"}`
      : status === "offline"
        ? "Start the backend: cd backend && python server.py"
        : "Checking the backend";
  return (
    <span
      title={title}
      className={`hidden lg:inline-flex items-center gap-2 rounded-full border border-sky-border/40 bg-white/70 px-3 py-1.5 font-heading text-[10px] font-extrabold uppercase tracking-wider ${view.cls}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${view.dot}`} />
      {view.text}
    </span>
  );
}

export default function Navbar({ onOpenPalette }) {
  const links = [
    { to: "/", label: "Upload Control" },
    { to: "/live", label: "Live Command Center" },
    { to: "/analytics", label: "Intelligence Analytics" },
  ];

  return (
    <nav className="sticky top-0 z-50 glass-card border-b border-sky-border/40 backdrop-blur-md bg-white/60">
      <div className="max-w-screen-xl mx-auto px-6 py-3.5 flex items-center justify-between">
        {/* Left Logo and Title */}
        <div className="flex items-center gap-3 select-none">
          <div className="relative flex items-center justify-center w-10 h-10 rounded-xl overflow-hidden shadow-sm border border-sky-border/40">
            <img src="/logo.png" alt="IRIS Logo" className="w-full h-full object-cover" />
          </div>
          <div className="flex flex-col">
            <span className="font-heading font-extrabold text-base tracking-tight text-sky-dark leading-tight">
              IRIS
            </span>
            <span className="text-[10px] text-[#0284C7] tracking-widest uppercase font-mono font-bold leading-none">
              Indian Road Intelligence
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
        <BackendPill />
        {/* Right Nav Links with framer-motion sliding layout indicator */}
        <div className="flex items-center gap-1.5 p-1 bg-sky-surface/30 border border-sky-border/30 rounded-full">
          {links.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className="relative px-5 py-2 text-xs font-semibold tracking-wide rounded-full transition-all duration-300 select-none"
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.div
                      layoutId="active-nav-indicator"
                      className="absolute inset-0 bg-[#0284C7] rounded-full shadow-md shadow-[#0284C7]/20"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <span
                    className={`relative z-10 font-heading transition-colors duration-300 ${
                      isActive ? "text-white font-bold" : "text-sky-dark hover:text-[#0284C7]"
                    }`}
                  >
                    {label}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden sm:inline-flex items-center gap-2 rounded-full border border-sky-border/40 bg-white/70 px-3 py-1.5 text-[10px] font-heading font-extrabold uppercase tracking-wider text-sky-dark/60 transition-all duration-300 hover:border-sky-default hover:text-sky-default"
          aria-label="Open command palette"
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
          <span className="rounded-md border border-sky-border/60 bg-white px-1.5 py-0.5 font-mono text-[9px] text-sky-dark">{MOD} K</span>
        </button>
        </div>
      </div>
    </nav>
  );
}
