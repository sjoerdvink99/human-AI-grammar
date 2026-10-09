import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectFile = path.join(root, 'data', 'project.json');
const app = express();
app.use(express.json({ limit: '50mb' }));

const route = (p: string, fn: (body: any) => Promise<unknown>) =>
  app.post(`/api/${p}`, async (req, res) => {
    const t = Date.now();
    try {
      res.json(await fn(req.body));
      console.log(`${p} ok ${Date.now() - t}ms`);
    } catch (e: any) {
      console.error(`${p} failed:`, e?.message);
      res.status(500).json({ error: e?.message ?? String(e) });
    }
  });

route('generate-image', async (b) => ({ svg: await ops.generateImage(String(b.prompt), b.model, Number(b.index), Number(b.total)) }));
route('extract-scene-graph', (b) => ops.extractSceneGraph(b.image, String(b.prompt)));
route('assign-labels', async (b) => ({ labels: await ops.assignLabels(b.schema, b.images) }));
route('suggest-topics', async (b) => ({ topics: await ops.suggestTopics(b.sceneGraph, b.images) }));
route('suggest-criteria', async (b) => ({ suggestions: await ops.suggestCriteria(String(b.topic), b.sceneGraph, b.images) }));
route('evaluate-suggestions', async (b) => ({ ratings: await ops.evaluateSuggestions(b.suggestions, b.images) }));
route('suggest-prompts', async (b) => ({ prompts: await ops.suggestPrompts(String(b.prompt), b.sceneGraph) }));
route('complete-note', async (b) => ({ completion: await ops.completeNote(String(b.notes ?? ''), b.evidence ?? []) }));

app.get('/api/project', async (_req, res) => {
  try { res.type('json').send(await fs.readFile(projectFile, 'utf8')); } catch { res.json(null); }
});
app.put('/api/project', async (req, res) => {
  await fs.mkdir(path.dirname(projectFile), { recursive: true });
  await fs.writeFile(projectFile, JSON.stringify(req.body));
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
