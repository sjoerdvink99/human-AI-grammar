import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { model1Generate, model2Generate } from './models.ts';
import { tool4Fetch, tool4Search } from './library.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

// Process 2 — [model_1 generate]~ : r5 -> one candidate of r6*
app.post('/api/model1/generate', async (req, res) => {
  const { prompt, variant } = req.body ?? {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'prompt required' });
  try {
    res.json(await model1Generate(prompt, Number(variant) || 0));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// Process 2 — [model_2 generate]~ : r7_2 (+ r4 context) -> r8
app.post('/api/model2/generate', async (req, res) => {
  const { svg, title, sceneContext } = req.body ?? {};
  if (typeof svg !== 'string' || !svg.includes('<svg')) return res.status(400).json({ error: 'svg required' });
  try {
    res.json(await model2Generate(svg, String(title ?? 'object'), String(sceneContext ?? '')));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// Process 3 — [tool_4 execute] : r10 -> r11*
app.get('/api/library/search', (req, res) => {
  res.json(tool4Search(String(req.query.q ?? '')));
});

// Process 3 — [tool_4 execute] : r12 -> r13
app.get('/api/library/asset/:id', (req, res) => {
  const m = tool4Fetch(req.params.id);
  if (!m) return res.status(404).json({ error: 'not found' });
  res.json(m);
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
