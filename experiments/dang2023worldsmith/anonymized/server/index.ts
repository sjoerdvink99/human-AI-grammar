import express from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModelRequest, ModelResponse } from '../shared/types.ts';
import { runOperation } from './operations.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const stateFile = path.join(dataDir, 'state.json');
const OPS = new Set([
  'generateFromPrompt',
  'generateFromSketch',
  'modifyWithReference',
  'modifyRegions',
  'modifyFromNode',
  'generateBranch',
  'blendRegion',
  'composeScene',
]);

const app = express();
app.use(express.json({ limit: '60mb' }));

/** One candidate per request; the client issues one request per slot of a collection. */
app.post('/api/model', async (req, res) => {
  const body = req.body as { request: ModelRequest; variant?: number };
  if (!body?.request || !OPS.has(body.request.op)) {
    res.status(400).json({ error: 'unknown operation' } satisfies ModelResponse);
    return;
  }
  const started = Date.now();
  try {
    const visual = await runOperation(body.request, body.variant ?? 0);
    console.log(`[model] ${body.request.op} #${body.variant ?? 0} ok in ${Date.now() - started}ms`);
    res.json({ visual } satisfies ModelResponse);
  } catch (e) {
    console.error(`[model] ${body.request.op} failed:`, (e as Error).message);
    res.status(502).json({ error: (e as Error).message } satisfies ModelResponse);
  }
});

app.get('/api/state', async (_req, res) => {
  try {
    res.type('json').send(await readFile(stateFile, 'utf8'));
  } catch {
    res.json(null);
  }
});

app.put('/api/state', async (req, res) => {
  await mkdir(dataDir, { recursive: true });
  await writeFile(stateFile, JSON.stringify(req.body));
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.use((_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
