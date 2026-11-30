// Shortcut list shown in the help sheet (keep in sync with useHotkeys calls).
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";

export const SHORTCUTS = [
  { group: "Anywhere", items: [
    { keys: [MOD, "K"], label: "Open command palette" },
    { keys: ["?"], label: "Show keyboard shortcuts" },
    { keys: ["G", "U"], label: "Go to Upload Control" },
    { keys: ["G", "L"], label: "Go to Live Command Center" },
    { keys: ["G", "A"], label: "Go to Intelligence Analytics" },
  ] },
  { group: "Live Command Center", items: [
    { keys: ["Space"], label: "Pause / resume the dashboard" },
    { keys: ["F"], label: "Video fullscreen (or double-click the video)" },
    { keys: ["S"], label: "Save a snapshot of the current frame" },
    { keys: ["E"], label: "Export the session CSV" },
    { keys: ["R"], label: "Switch Real-time / Session report" },
    { keys: ["0"], label: "Reset video zoom" },
  ] },
  { group: "Video gestures", items: [
    { keys: ["Wheel"], label: "Zoom the video" },
    { keys: ["Drag"], label: "Pan while zoomed" },
    { keys: ["Pinch"], label: "Zoom on touch screens" },
    { keys: ["Swipe"], label: "Switch panels on phones" },
  ] },
];
