import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:3001', timeout: 700_000, proxyTimeout: 700_000 } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
