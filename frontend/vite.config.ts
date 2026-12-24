import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// `npm run build:demo` produces one self contained HTML file with the engine and
// a stand in backend running in the browser. The normal build talks to the API.
export default defineConfig(({ mode }) => ({
  plugins: mode === "demo" ? [react(), viteSingleFile()] : [react()],
  base: mode === "demo" ? "./" : "/",
  build: mode === "demo" ? { outDir: "dist-demo" } : {},
  // The Akoka data file lives with the backend, one folder up, so both read the same numbers.
  server: { proxy: { "/api": "http://localhost:8000" }, fs: { allow: [".."] } },
}));
