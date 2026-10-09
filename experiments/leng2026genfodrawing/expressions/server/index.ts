import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPS } from './ops.js';

const app = express();
app.use(express.json({ limit: '40mb' }));

app.post('/api/op/:name', async (req, res) => {
  const op = OPS[req.params.name];
  if (!op) return res.status(404).json({ error: `unknown operation ${req.params.name}` });
  const t0 = Date.now();
  try {
    const result = await op(req.body as never);
    console.log(`[op] ${req.params.name} ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    res.json({ result });
  } catch (e) {
    console.error(`[op] ${req.params.name} failed:`, (e as Error).message);
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
