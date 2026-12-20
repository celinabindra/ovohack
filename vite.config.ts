import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  publicDir: "src/frontend/public",
  build: {
    assetsInlineLimit: (path) => (/\.svg$/i.test(path) ? false : undefined),
  },
  server: {
    fs: {
      // Retain Vite's default exclusions and keep local workspace storage private.
      deny: [
        ".env", ".env.*", "*.{crt,pem,key,p12,pfx,cer,der}", ".npmrc", ".yarnrc.yml", "**/.git/**",
        "**/data/**", "**/tools/offline/runs/**", "**/*.{db,sqlite,sqlite3}", "**/*.{db,sqlite,sqlite3}-*",
      ],
    },
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});
