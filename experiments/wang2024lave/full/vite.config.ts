import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001', '/media': 'http://localhost:3001' } },
  test: { root: '.', include: ['server/**/*.test.ts', 'client/src/**/*.test.tsx'], env: { DATA_DIR: '/tmp/systemx-test-data' } },
} as any);
