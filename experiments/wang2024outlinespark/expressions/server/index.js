import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/samples', express.static(path.join(root, 'samples')));

const route = (fn) => async (req, res) => {
  const t0 = Date.now();
  try {
    const result = await fn(req.body || {});
    console.log(`${req.path} ok in ${Date.now() - t0} ms`);
    res.json(result);
  } catch (e) {
    console.error(`${req.path} failed:`, e.message);
    res.status(500).json({ error: e.message });
  }
};

const need = (v, name) => {
  if (!v || (Array.isArray(v) && !v.length)) throw new Error(`missing ${name}`);
  return v;
};

// Process 1 — [model extract]~
app.post('/api/keywords', route(async ({ cells }) => ({ keywords: await ops.extractCellKeywords(need(cells, 'cells')) })));

// Process 3 — [model extract]~ and [model select]
app.post('/api/topics/candidates', route(async ({ cells, outline }) => ({
  candidates: await ops.extractCandidateTopics(need(cells, 'cells'), outline || { children: [] }),
})));
app.post('/api/topics/select', route(async ({ cells, outline, candidates, request }) => ({
  suggested: await ops.selectSuggestedTopics(need(cells, 'cells'), outline || { children: [] }, need(candidates, 'candidates'), request || {}),
})));

// Process 4 — [model match]
app.post('/api/match', route(async ({ cells, outline, units }) => ({
  matches: await ops.matchCells(need(cells, 'cells'), outline, need(units, 'units')),
})));

// Processes 4, 5, 8 — [model translate]~
app.post('/api/bullets', route(async ({ cells, title, path: p, options }) =>
  ops.translateBullets(need(cells, 'cells'), { title, path: p, options })));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
