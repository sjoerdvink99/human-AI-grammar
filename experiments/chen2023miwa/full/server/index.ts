// One server: demo target sites (/sites) + the app (Vite middleware in dev, dist/ in production).
// Same origin is required so tool_1 (recorder/highlighter) can access the target page's DOM.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sitesRouter } from './sites.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 5173);
const app = express();
app.use(sitesRouter());

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
