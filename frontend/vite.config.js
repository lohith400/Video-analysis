import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 3000 },
  build: {
    rollupOptions: {
      output: {
        // keep the charting library in its own cacheable chunk
        manualChunks: { recharts: ["recharts"], react: ["react", "react-dom", "react-router-dom"] },
      },
    },
  },
  test: { environment: "node" },
});
