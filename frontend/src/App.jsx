import { useCallback, useRef, useState } from "react";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import Home from "./pages/Home";
import LiveAnalysis from "./pages/LiveAnalysis";
import Analytics from "./pages/Analytics";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import CommandPalette, { ShortcutsDialog } from "./components/CommandPalette";
import { useHotkeys } from "./hooks/useHotkeys";

function Page({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const gPressed = useRef(0);

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const showShortcuts = useCallback(() => setHelpOpen(true), []);
  const goTo = (to) => () => {
    if (Date.now() - gPressed.current < 1200) {
      gPressed.current = 0;
      navigate(to);
    }
  };

  useHotkeys({
    "mod+k": () => setPaletteOpen((o) => !o),
    "?": () => setHelpOpen((o) => !o),
    g: () => (gPressed.current = Date.now()),
    u: goTo("/"),
    l: goTo("/live"),
    a: goTo("/analytics"),
  });

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: "#F0F9FF" }}>
      <Navbar onOpenPalette={openPalette} />
      <div className="flex-1">
        <AnimatePresence mode="wait">
          <Routes location={location} key={location.pathname}>
            <Route path="/" element={<Page><Home /></Page>} />
            <Route path="/live" element={<Page><LiveAnalysis /></Page>} />
            <Route path="/analytics" element={<Page><Analytics /></Page>} />
            <Route path="*" element={<Page><Home /></Page>} />
          </Routes>
        </AnimatePresence>
      </div>
      <Footer />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onShowShortcuts={showShortcuts} />
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
