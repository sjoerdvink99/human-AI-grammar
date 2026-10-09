import { defineConfig } from 'vite';
export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api/': 'http://localhost:8787', '/data/': 'http://localhost:8787' } },
});
