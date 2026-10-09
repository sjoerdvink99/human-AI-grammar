import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: { port: 5173, proxy: { "/api": "http://localhost:3001", "/uploads": "http://localhost:3001" } },
  test: { root: ".", include: ["server/test/**/*.test.ts"] },
} as any);
