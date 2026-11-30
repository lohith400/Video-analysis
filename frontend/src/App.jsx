import { Link, Route, Routes } from "react-router-dom";
import AppShell from "./components/layout/AppShell";
import NewAnalysis from "./pages/NewAnalysis";
import LiveMonitor from "./pages/LiveMonitor";
import Analytics from "./pages/Analytics";
import { EmptyState } from "./components/ui";

function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      action={
        <Link to="/" className="text-sm font-medium text-sky-700 hover:underline">
          Go to New analysis
        </Link>
      }
    >
      The address you opened does not exist.
    </EmptyState>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<NewAnalysis />} />
        <Route path="live" element={<LiveMonitor />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
