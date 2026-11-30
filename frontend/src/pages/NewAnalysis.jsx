import { cx } from "../lib/cx";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bike, Camera, Car, FileVideo, Footprints, Image as ImageIcon, Radio, ScanText, UploadCloud, X } from "lucide-react";
import { connectStream, uploadFile } from "../lib/api";
import { useHealth } from "../hooks/useHealth";
import { Alert, Button, Card, CardHeader, Progress } from "../components/ui";

const formatBytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`);
const STREAM_RE = /^(rtsp|rtsps|rtmp|http|https):\/\/\S+$/i;

function Dropzone({ accept, kind, file, onFile, disabled, preview }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const pick = (f) => f && onFile(f);

  return (
    <div>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !disabled && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) pick(e.dataTransfer.files?.[0]);
        }}
        className={cx(
          "flex h-36 flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600",
          disabled ? "cursor-not-allowed border-slate-200 bg-slate-50" : "cursor-pointer",
          over ? "border-sky-500 bg-sky-50" : !disabled && "border-slate-300 hover:border-slate-400 hover:bg-slate-50",
        )}
      >
        {preview ? (
          <img src={preview} alt="Selected image preview" className="h-full max-h-32 rounded object-contain" />
        ) : (
          <>
            <UploadCloud className="mb-2 h-6 w-6 text-slate-400" aria-hidden />
            <p className="text-sm text-slate-700">
              <span className="font-medium text-sky-700">Choose a {kind}</span> or drag it here
            </p>
            <p className="mt-0.5 text-xs text-slate-500">{kind === "video" ? "MP4, MOV, AVI, MKV" : "JPG, PNG"}</p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {file && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
          <span className="truncate font-medium text-slate-700" title={file.name}>
            {file.name}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-slate-500">
            {formatBytes(file.size)}
            {!disabled && (
              <button type="button" onClick={() => onFile(null)} className="rounded p-0.5 hover:bg-slate-200" aria-label="Remove file">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

function FileCard({ kind, icon, title, subtitle, accept, backendReady, onStarted }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choose = (f) => {
    setError("");
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    if (!f) return setFile(null);
    if (!f.type.startsWith(`${kind}/`)) {
      setFile(null);
      return setError(`That is not a ${kind} file.`);
    }
    setFile(f);
    if (kind === "image") setPreview(URL.createObjectURL(f));
  };

  const start = async () => {
    setBusy(true);
    setError("");
    setProgress(0);
    try {
      await uploadFile(file, setProgress);
      onStarted();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <CardHeader title={title} subtitle={subtitle} icon={icon} />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <Dropzone accept={accept} kind={kind} file={file} onFile={choose} disabled={busy} preview={preview} />
        {busy && (
          <div className="space-y-1">
            <Progress value={progress} />
            <p className="text-xs text-slate-500">{progress < 100 ? `Uploading… ${progress}%` : "Upload complete, starting analysis…"}</p>
          </div>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="mt-auto">
          <Button className="w-full" disabled={!file || !backendReady} loading={busy} onClick={start}>
            {kind === "video" ? "Analyse video" : "Analyse image"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function StreamCard({ backendReady, onStarted }) {
  const [mode, setMode] = useState("url");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const urlValid = STREAM_RE.test(url.trim());

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      await connectStream(mode === "webcam" ? "webcam" : url.trim());
      onStarted();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col">
      <CardHeader title="Live stream" subtitle="IP camera (RTSP/HTTP) or the server's webcam" icon={Radio} />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Stream type">
          {[
            { id: "url", label: "Camera URL", icon: Radio },
            { id: "webcam", label: "Webcam", icon: Camera },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              onClick={() => setMode(id)}
              className={cx(
                "flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition-colors",
                mode === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
        {mode === "url" ? (
          <div className="space-y-1.5">
            <label htmlFor="stream-url" className="text-xs font-medium text-slate-700">
              Stream address
            </label>
            <input
              id="stream-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="rtsp://user:pass@192.168.1.20:554/stream1"
              className="h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
              aria-invalid={url !== "" && !urlValid}
            />
            <p className={cx("text-xs", url && !urlValid ? "text-rose-600" : "text-slate-500")}>
              {url && !urlValid
                ? "Use an rtsp://, rtmp:// or http(s):// address."
                : "The backend opens this address itself, so it must be reachable from the server."}
            </p>
          </div>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            Uses camera 0 on the machine running the backend, not the camera of this browser.
          </p>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="mt-auto">
          <Button className="w-full" disabled={!backendReady || (mode === "url" && !urlValid)} loading={busy} onClick={start}>
            Connect
          </Button>
        </div>
      </div>
    </Card>
  );
}

const CAPABILITIES = [
  { icon: Car, title: "Vehicle counting", text: "Cars, two-wheelers, autos, buses and trucks, counted once when they cross the counting line." },
  { icon: ScanText, title: "Number plates", text: "Indian plates read with OCR, including two-line scooter and auto plates." },
  { icon: Bike, title: "Helmet compliance", text: "Rider and pillion checked separately; violations are linked to the plate." },
  { icon: Footprints, title: "Pedestrians", text: "People on foot, with riders and passengers excluded." },
];

export default function NewAnalysis() {
  const navigate = useNavigate();
  const { state, data } = useHealth();
  const backendReady = state === "online";
  const goLive = () => navigate("/live");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Start an analysis</h1>
        <p className="mt-1 text-sm text-slate-500">Upload traffic footage or connect a camera. Results stream to the live monitor as they are produced.</p>
      </div>

      {state === "offline" && (
        <Alert tone="danger" title="The backend is not reachable">
          Start it from the <code className="rounded bg-white/60 px-1">backend</code> folder with{" "}
          <code className="rounded bg-white/60 px-1">python server.py</code>. This page reconnects automatically.
        </Alert>
      )}
      {state === "unauthorized" && (
        <Alert tone="warning" title="API key rejected">
          The frontend&apos;s VITE_API_KEY does not match the backend&apos;s IRIS_API_KEY.
        </Alert>
      )}
      {backendReady && data?.analysis_running && (
        <Alert
          tone="info"
          title="An analysis is already running"
          action={
            <Button size="sm" variant="secondary" onClick={goLive}>
              Open live monitor
            </Button>
          }
        >
          Starting a new one stops the current run.
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <FileCard
          kind="video"
          accept="video/*"
          icon={FileVideo}
          title="Video file"
          subtitle="Counts, plates, helmets and pedestrians, with a final report"
          backendReady={backendReady}
          onStarted={goLive}
        />
        <FileCard
          kind="image"
          accept="image/*"
          icon={ImageIcon}
          title="Single image"
          subtitle="Detections and plates in one picture"
          backendReady={backendReady}
          onStarted={goLive}
        />
        <StreamCard backendReady={backendReady} onStarted={goLive} />
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">What IRIS measures</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-xl border border-slate-200 bg-white p-4">
              <Icon className="h-5 w-5 text-sky-600" aria-hidden />
              <p className="mt-2 text-sm font-medium text-slate-900">{title}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
