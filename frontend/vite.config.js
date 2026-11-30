import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
  },
  build: {
    rollupOptions: {
      output: {
        // split big libraries into their own cacheable files
        manualChunks: { recharts: ["recharts"], motion: ["framer-motion"], react: ["react", "react-dom", "react-router-dom"] },
      },
    },
  },
});
