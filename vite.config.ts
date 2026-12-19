import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    assetsInlineLimit: (path) => (/\.svg$/i.test(path) ? false : undefined),
  },
  server: {
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
