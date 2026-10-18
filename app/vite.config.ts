import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dev server proxies /api to the Worker so the app stays same-origin: the Worker's CORS admits only APP_ORIGIN.
export default defineConfig({
  plugins: [react()],
  build: { target: "es2022" },
  server: {
    proxy: { "/api": { target: "https://leanpaper-api.leanpaper.workers.dev", changeOrigin: true } },
  },
});
