import express from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOp, HttpError } from './ops.ts';
import { emptyProject, type OpRequest } from '../src/shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = path.join(root, 'data', 'project.json');
const app = express();
app.use(express.json({ limit: '50mb' }));

app.get('/api/project', async (_req, res) => {
  try {
    res.json(JSON.parse(await readFile(dataFile, 'utf8')));
  } catch {
    res.json(emptyProject());
  }
});

app.put('/api/project', async (req, res) => {
  await mkdir(path.dirname(dataFile), { recursive: true });
  await writeFile(dataFile, JSON.stringify(req.body));
  res.json({ ok: true });
});

app.post('/api/op', async (req, res) => {
  const { op, variant, input } = req.body as OpRequest;
  const started = Date.now();
  try {
    const svg = await runOp(op, Number(variant) || 0, input ?? {});
    console.log(`[op] ${op}#${variant} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    res.json({ svg });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    console.warn(`[op] ${op}#${variant} failed: ${(e as Error).message}`);
    res.status(status).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.use((_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Tile World server on http://localhost:${port}`));
