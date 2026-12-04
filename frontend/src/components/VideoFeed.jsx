import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Camera as CameraIcon, Maximize2, Minimize2, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { useCommand } from "../hooks/useHotkeys";
import { useToast } from "./Toaster";
import { formatVideoTime, progressPct } from "../lib/live";
import { Camera } from "lucide-react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Wheel / pinch zoom, drag pan, double-click fullscreen, snapshot. */
function useVideoGestures(rootRef, viewRef, hasFrame) {
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const pointers = useRef(new Map());
  const pinch = useRef(null);
  const drag = useRef(null);

  const zoomAt = useCallback((factor, cx, cy) => {
    setView((v) => {
      const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (zoom === MIN_ZOOM) return { zoom: 1, x: 0, y: 0 };
      // keep the point under the cursor fixed while zooming
      const k = zoom / v.zoom;
      return { zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  }, []);

  const reset = useCallback(() => setView({ zoom: 1, x: 0, y: 0 }), []);

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.();
  }, [rootRef]);

  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [rootRef]);

  // non-passive wheel listener so the page does not scroll while zooming the video
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // the video element only exists once frames arrive, so re-attach then
  }, [viewRef, zoomAt, hasFrame]);

  const handlers = {
    onPointerDown: (e) => {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
        drag.current = null;
      } else {
        drag.current = { x: e.clientX, y: e.clientY };
      }
    },
    onPointerMove: (e) => {
      if (!pointers.current.has(e.pointerId)) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.current && pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const r = viewRef.current.getBoundingClientRect();
        zoomAt(dist / pinch.current.dist, (a.x + b.x) / 2 - r.left - r.width / 2, (a.y + b.y) / 2 - r.top - r.height / 2);
        pinch.current.dist = dist;
      } else if (drag.current) {
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        drag.current = { x: e.clientX, y: e.clientY };
        setView((v) => (v.zoom > 1 ? { ...v, x: v.x + dx, y: v.y + dy } : v));
      }
    },
    onPointerUp: (e) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinch.current = null;
      if (pointers.current.size === 0) drag.current = null;
    },
    onDoubleClick: toggleFullscreen,
  };
  handlers.onPointerCancel = handlers.onPointerUp;

  return { view, fullscreen, handlers, zoomAt, reset, toggleFullscreen };
}

function ToolButton({ label, onClick, children, disabled }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-8 w-8 items-center justify-center rounded-xl text-sky-dark transition-all duration-200 hover:bg-sky-default hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-sky-dark"
    >
      {children}
    </button>
  );
}

function LegendSwatch({ color, label, line }) {
  return (
    <span className="flex items-center gap-1.5">
      {line ? (
        <span className="h-0.5 w-4 rounded" style={{ backgroundColor: color }} />
      ) : (
        <span className="h-2.5 w-2.5 rounded-sm border-2" style={{ borderColor: color }} />
      )}
      {label}
    </span>
  );
}

export default function VideoFeed({ frameData, fps, source, isActive, progress = null, violationInView = false }) {
  const rootRef = useRef(null);
  const viewRef = useRef(null);
  const { toast } = useToast();
  const { view, fullscreen, handlers, zoomAt, reset, toggleFullscreen } = useVideoGestures(rootRef, viewRef, !!frameData);

  const snapshot = useCallback(() => {
    if (!frameData) {
      toast({ title: "No frame yet", description: "Start an analysis to capture a snapshot.", tone: "warning" });
      return;
    }
    const a = document.createElement("a");
    a.href = `data:image/jpeg;base64,${frameData}`;
    a.download = `iris_frame_${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast({ title: "Snapshot saved", description: "The annotated frame was downloaded as a JPG.", tone: "success" });
  }, [frameData, toast]);

  useCommand({ fullscreen: toggleFullscreen, snapshot, zoomreset: reset });

  const isLive = source === "LIVE" || source === "WEBCAM";
  const pct = isLive ? null : progressPct(progress);

  return (
    <div
      ref={rootRef}
      className={`relative rounded-2xl overflow-hidden glass-card select-none group ${fullscreen ? "!rounded-none" : ""}`}
      style={{
        backgroundColor: "#F0F9FF",
        border: isActive ? "2px solid #0284C7" : "1px solid #BAE6FD",
        aspectRatio: "16/9",
        boxShadow: isActive ? "0 20px 40px -15px rgba(2, 132, 199, 0.25), 0 10px 15px -10px rgba(2, 132, 199, 0.15)" : "none",
      }}
    >
      {frameData ? (
        <div
          ref={viewRef}
          {...handlers}
          className={`w-full h-full overflow-hidden bg-slate-950 touch-none ${view.zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"}`}
        >
          <img
            src={`data:image/jpeg;base64,${frameData}`}
            alt="Annotated live feed from the analysis pipeline"
            draggable={false}
            className="w-full h-full object-contain will-change-transform"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transition: view.zoom === 1 ? "transform 0.2s ease-out" : "none" }}
          />
        </div>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-4 bg-sky-surface/20 relative">
          {/* Radar background grid scanning lines effect */}
          <div className="absolute inset-0 grid grid-cols-8 grid-rows-8 opacity-15 pointer-events-none">
            {Array.from({ length: 64 }).map((_, i) => (
              <div key={i} className="border-[0.5px] border-sky-border/40" />
            ))}
          </div>

          {/* Glowing camera standby reticle */}
          <div className="w-20 h-20 rounded-full bg-white flex items-center justify-center border border-sky-border shadow-inner relative animate-pulse">
            <Camera className="w-10 h-10 text-sky-default" strokeWidth={1.2} />
            <div className="absolute inset-0 rounded-full border border-sky-default animate-[ping_2.5s_infinite] opacity-25" />
          </div>

          <div className="text-center z-10 px-4">
            <h4 className="font-heading font-extrabold text-xs text-sky-dark tracking-widest uppercase">Waiting for video</h4>
            <p className="text-[9px] font-heading font-extrabold text-sky-default uppercase tracking-wider mt-1.5 opacity-80">
              Upload a video or connect a camera on the Upload page
            </p>
          </div>
        </div>
      )}

      {/* Status chips */}
      {isActive && (
        <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg bg-slate-900/75 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
            <span className={`h-2 w-2 rounded-full ${isLive ? "animate-pulse bg-red-500" : "bg-amber-400"}`} />
            {isLive ? "Live" : "Video"}
            {!isLive && progress?.video_time != null && (
              <span className="text-white/70">
                {formatVideoTime(progress.video_time)}
                {progress.video_duration ? ` / ${formatVideoTime(progress.video_duration)}` : ""}
              </span>
            )}
          </span>
          {fps !== null && fps !== undefined && (
            <span className="rounded-lg bg-slate-900/75 px-2.5 py-1 font-mono text-[10px] font-semibold text-white backdrop-blur">
              {Number(fps).toFixed(1)} FPS
            </span>
          )}
        </div>
      )}
      {isActive && violationInView && (
        <motion.span
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-lg bg-red-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-lg"
        >
          🚨 Helmet violation in view
        </motion.span>
      )}

      {/* Legend + progress */}
      {isActive && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-gradient-to-t from-slate-900/80 to-transparent px-4 pb-2.5 pt-6 text-[10px] font-medium text-white/90">
            <LegendSwatch color="#0284C7" line label="Counting line" />
            <LegendSwatch color="#00C800" label="Number plate" />
            <LegendSwatch color="#22C55E" label="Helmet OK" />
            <LegendSwatch color="#EF4444" label="No helmet" />
          </div>
          {pct !== null && (
            <div className="h-1 w-full bg-white/20">
              <div className="h-full bg-sky-mid transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
      )}
      {/* Video toolbar (zoom, snapshot, fullscreen) */}
      {frameData && (
        <div className="absolute right-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-sky-border/40 bg-white/85 p-1 shadow-md backdrop-blur-md opacity-100 transition-opacity duration-300 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
          <ToolButton label="Zoom in" onClick={() => zoomAt(1.4, 0, 0)} disabled={view.zoom >= MAX_ZOOM}>
            <ZoomIn className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Zoom out" onClick={() => zoomAt(1 / 1.4, 0, 0)} disabled={view.zoom <= MIN_ZOOM}>
            <ZoomOut className="h-4 w-4" />
          </ToolButton>
          <ToolButton label="Reset zoom (0)" onClick={reset} disabled={view.zoom === 1}>
            <RotateCcw className="h-4 w-4" />
          </ToolButton>
          <span className="mx-1.5 my-0.5 h-px bg-sky-border/60" />
          <ToolButton label="Save snapshot (S)" onClick={snapshot}>
            <CameraIcon className="h-4 w-4" />
          </ToolButton>
          <ToolButton label={fullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </ToolButton>
        </div>
      )}
      {view.zoom > 1 && (
        <span className="absolute left-1/2 bottom-10 z-20 -translate-x-1/2 rounded-full bg-sky-dark/80 px-2.5 py-1 font-mono text-[10px] font-bold text-white">
          {view.zoom.toFixed(1)}×
        </span>
      )}
    </div>
  );
}
