import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8787', '/thumbnails': 'http://localhost:8787' },
  },
  preview: { port: 5173, proxy: { '/api': 'http://localhost:8787', '/thumbnails': 'http://localhost:8787' } },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
