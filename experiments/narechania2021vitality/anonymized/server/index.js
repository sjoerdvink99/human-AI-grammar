import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseCsv, tool1Select, tool2Extract, tool3Modify, tool4Translate } from './pipeline.js';
import { model1Translate, model2Translate, MODEL_1, MODEL_2 } from './embed.js';
import { tool6MatchNeighbours, tool6MatchQuery } from './match.js';

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.resolve('public')));

const datasets = new Map(); // id -> { r4, r5, r6, r7, r8, ... }
const jobs = new Map();     // id -> { stage, progress, error, datasetId }

app.get('/api/sample', (_req, res) => res.type('text/csv').send(fs.readFileSync(path.resolve('data/sample.csv'), 'utf8')));

app.get('/api/config', (_req, res) => res.json({
  model1: { label: MODEL_1.label, axes: MODEL_1.axes, model: MODEL_1.model },
  model2: { label: MODEL_2.label, axes: MODEL_2.axes, model: MODEL_2.model },
}));

// Process 1: r1 -> tool_1 select -> tool_2 extract -> tool_3 modify -> model_1 -> model_2 -> tool_4
app.post('/api/process1', (req, res) => {
  let r1;
  try { r1 = parseCsv(String(req.body.csv || '')); } catch (e) { return res.status(400).json({ error: e.message }); }
  const jobId = crypto.randomUUID();
  const job = { stage: 'tool_1 select', steps: {}, error: null, datasetId: null };
  jobs.set(jobId, job);
  res.json({ jobId });
  (async () => {
    const r2 = tool1Select(r1);
    job.steps.tool_1 = `${r1.rows.length} → ${r2.rows.length} rows`;
    job.stage = 'tool_2 extract';
    const r3 = tool2Extract(r2);
    job.steps.tool_2 = `text column “${r3.textColumn}”, metadata [${r3.metaColumns.join(', ')}]`;
    job.stage = 'tool_3 modify';
    const r4 = tool3Modify(r3);
    job.steps.tool_3 = `${r3.rows.length} → ${r4.rows.length} clean rows`;
    if (r4.rows.length < 3) throw new Error('need at least 3 non-empty, distinct texts');
    const texts = r4.rows.map(r => r.text);
    job.stage = 'model_1 translate';
    const r5 = await model1Translate(texts, (d, n) => (job.steps.model_1 = n ? `batch ${d}/${n}` : "all vectors cached"));
    job.stage = 'model_2 translate';
    const r6 = await model2Translate(texts, (d, n) => (job.steps.model_2 = n ? `batch ${d}/${n}` : "all vectors cached"));
    job.stage = 'tool_4 translate';
    const r7 = tool4Translate(r5), r8 = tool4Translate(r6);
    const datasetId = crypto.randomUUID();
    datasets.set(datasetId, { r4, r5, r6, r7, r8 });
    job.datasetId = datasetId;
    job.stage = 'done';
  })().catch(e => { job.error = e.message; job.stage = 'failed'; });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'no such job' });
  const out = { ...job };
  if (job.datasetId) out.dataset = { id: job.datasetId, ...datasets.get(job.datasetId) };
  res.json(out);
});

function getDataset(req, res) {
  const ds = datasets.get(req.body.datasetId);
  if (!ds) res.status(404).json({ error: 'dataset not found — rerun process 1' });
  return ds;
}

// Process 3: r17 + r18 -> tool_6 match -> r19 + r20
app.post('/api/neighbors', (req, res) => {
  const ds = getDataset(req, res); if (!ds) return;
  const k = Math.max(1, Math.min(20, Number(req.body.r18?.k) || 5));
  const seedIds = (req.body.r17 || []).map(String);
  if (!seedIds.length) return res.status(400).json({ error: 'select at least one row' });
  res.json({ r19: tool6MatchNeighbours({ ids: ds.r4.rows.map(r => r.id), r5: ds.r5, r6: ds.r6, seedIds, k }) });
});

// Process 4: r23 -> model_1 translate -> r24 -> tool_6 match -> r25 + r26
app.post('/api/query', async (req, res) => {
  const ds = getDataset(req, res); if (!ds) return;
  const query = String(req.body.r23?.query || '').trim();
  const k = Math.max(1, Math.min(30, Number(req.body.r23?.k) || 8));
  if (!query) return res.status(400).json({ error: 'enter a query' });
  try {
    const [r24] = await model1Translate([query.slice(0, 500)]);
    res.json({ r24, r25: tool6MatchQuery({ ids: ds.r4.rows.map(r => r.id), r5: ds.r5, r24, k }) });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running on http://localhost:${PORT}`));
