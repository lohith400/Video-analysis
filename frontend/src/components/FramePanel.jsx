import { Snowflake, VideoOff } from "lucide-react";
import { useFrame } from "../hooks/useAnalysisFeed";
import { Badge, StatusDot } from "./ui";

const SOURCE_LABEL = { VIDEO: "Video file", IMAGE: "Image", LIVE: "Live stream", WEBCAM: "Webcam" };

/** Annotated frame from the backend. Subscribes to the frame store directly so only this panel re-renders per frame. */
export default function FramePanel({ source, fps, running, frozen, emptyTitle, emptyText }) {
  const frame = useFrame();
  const live = source === "LIVE" || source === "WEBCAM";

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-slate-900">
      {frame ? (
        <img src={`data:image/jpeg;base64,${frame}`} alt="Annotated video frame from the analysis pipeline" className="h-full w-full object-contain" />
      ) : (
        <div className="flex h-full flex-col items-center justify-center px-6 text-center">
          <VideoOff className="mb-3 h-8 w-8 text-slate-600" aria-hidden />
          <p className="text-sm font-medium text-slate-200">{emptyTitle}</p>
          {emptyText && <p className="mt-1 max-w-sm text-xs text-slate-400">{emptyText}</p>}
        </div>
      )}
      {frame && (
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {running && (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-white backdrop-blur">
              <StatusDot tone={live ? "danger" : "success"} pulse />
              {live ? "LIVE" : "PROCESSING"}
            </span>
          )}
          {source && <span className="rounded-md bg-black/60 px-2 py-1 text-xs text-white backdrop-blur">{SOURCE_LABEL[source] ?? source}</span>}
          {running && fps > 0 && <span className="rounded-md bg-black/60 px-2 py-1 font-mono text-xs text-white backdrop-blur">{fps.toFixed(1)} fps</span>}
        </div>
      )}
      {frozen && (
        <div className="absolute right-3 top-3">
          <Badge tone="info">
            <Snowflake className="h-3 w-3" aria-hidden /> View frozen
          </Badge>
        </div>
      )}
    </div>
  );
}
