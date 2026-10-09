import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './ops.js';
import { executePython } from './execute.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIRS = [path.join(root, 'data'), path.join(root, 'uploads')];
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/vendor/hljs', express.static(path.join(root, 'node_modules/@highlightjs/cdn-assets/es')));
app.use('/vendor/hljs-styles', express.static(path.join(root, 'node_modules/@highlightjs/cdn-assets/styles')));

async function datasetPath(name) {
  if (!/^[\w.-]+\.csv$/.test(name || '')) throw new Error('Invalid dataset name');
  for (const d of DATA_DIRS) {
    const p = path.join(d, name);
    try { await fs.access(p); return p; } catch {}
  }
  throw new Error(`Dataset not found: ${name}`);
}

async function datasetInfo(name) {
  const text = await fs.readFile(await datasetPath(name), 'utf8');
  const lines = text.split(/\r?\n/).filter(Boolean);
  return { name, columns: lines[0].split(',').map((c) => c.trim()), sample: lines.slice(0, 6).join('\n'), rows: lines.length - 1 };
}

app.get('/api/datasets', async (_req, res) => {
  const names = [];
  for (const d of DATA_DIRS) {
    try { names.push(...(await fs.readdir(d)).filter((f) => f.endsWith('.csv'))); } catch {}
  }
  res.json(await Promise.all([...new Set(names)].map(datasetInfo)));
});

app.post('/api/datasets', async (req, res) => {
  try {
    const name = String(req.body.name || '').replace(/[^\w.-]/g, '_');
    if (!name.endsWith('.csv')) throw new Error('Only .csv files');
    await fs.mkdir(DATA_DIRS[1], { recursive: true });
    await fs.writeFile(path.join(DATA_DIRS[1], name), String(req.body.content || ''));
    res.json(await datasetInfo(name));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

function route(name, fn) {
  app.post(`/api/${name}`, async (req, res) => {
    const t = Date.now();
    try {
      const body = { ...req.body };
      if (body.dataset) body.datasetInfo = await datasetInfo(body.dataset);
      const out = await fn(body);
      console.log(`[${name}] ok in ${Date.now() - t}ms`);
      res.json(out);
    } catch (e) {
      console.error(`[${name}] failed:`, e.message);
      res.status(500).json({ error: e.message });
    }
  });
}

route('generate-code', ops.generateCode);       // P1 model generate
route('decompose-code', ops.decomposeCode);     // P2 model decompose
route('review-steps', ops.reviewSteps);         // P3 model generate
route('modify-code', ops.modifyCode);           // P3/P4/P7 model modify
route('suggest-steps', ops.suggestSteps);       // P4 model generate
route('match-selection', ops.matchSelection);   // P5 model match
route('execute', async ({ code, dataset }) => executePython(code, await datasetPath(dataset))); // P8 tool_2 execute

const port = Number(process.env.PORT || 5174);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
