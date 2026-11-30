// Backend access: REST via fetch, uploads via XHR (for progress), live data via WebSocket.

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");
export const API_KEY = import.meta.env.VITE_API_KEY || "";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function authHeaders(extra = {}) {
  return API_KEY ? { ...extra, "X-API-Key": API_KEY } : extra;
}

/** Turn a failed response into a message a person can act on. */
export function describeError(status, detail) {
  if (status === 0) return `Cannot reach the backend at ${API_URL}. Start it with "python server.py".`;
  if (status === 401) return "The backend rejected the API key. Set VITE_API_KEY to match IRIS_API_KEY.";
  if (status === 413) return "The file is too large for the server.";
  if (detail) return String(detail);
  return `The backend returned an error (HTTP ${status}).`;
}

async function request(path, { method = "GET", body, signal } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal,
      headers: authHeaders(body ? { "Content-Type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(describeError(0), 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) throw new ApiError(describeError(res.status, data?.detail), res.status);
  return data;
}

export const getHealth = (signal) => request("/health", { signal });
export const getAnalytics = (signal) => request("/analytics", { signal });
export const connectStream = (source) => request("/connect", { method: "POST", body: { source } });
export const stopAnalysis = () => request("/stop", { method: "POST" });

/** Upload a video or image and start analysis. onProgress receives 0-100. */
export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/upload`);
    if (API_KEY) xhr.setRequestHeader("X-API-Key", API_KEY);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(describeError(xhr.status, data?.detail), xhr.status));
    };
    xhr.onerror = () => reject(new ApiError(describeError(0), 0));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

/** WebSocket URL for the live feed; the key travels as a query param (browsers cannot set WS headers). */
export function feedUrl() {
  let base = API_URL;
  if (base.startsWith("/")) base = `${window.location.origin}${base}`;
  const url = `${base.replace(/^http/, "ws")}/video-feed`;
  return API_KEY ? `${url}?api_key=${encodeURIComponent(API_KEY)}` : url;
}
