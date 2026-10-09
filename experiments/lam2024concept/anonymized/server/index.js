import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './csv.js';
import { createState, setDataset, log, DEFAULT_CONFIG } from './state.js';
import { makeSlices, composeMatrix } from '../public/shared/matrix.js';
import * as P from './pipeline.js';
import { MODEL_ROLES } from './llm.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const state = createState();
setDataset(state, parseCsv(fs.readFileSync(path.join(root, 'data/sample.csv'), 'utf8')));

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(root, 'public')));

function publicState() {
  return {
    dataset: state.dataset,
    config: state.config,
    configVersion: state.configVersion,
    concepts: state.concepts,
    conceptsVersion: state.conceptsVersion,
    conceptsHistory: state.conceptsHistory.map((h) => ({ version: h.version, reason: h.reason, names: h.concepts.map((c) => c.name) })),
    labelsVersion: state.labelsVersion,
    sliceSpec: state.sliceSpec,
    slices: state.slices.map((s) => ({ id: s.id, name: s.name, size: s.docIds.length })),
    matrix: composeMatrix(state.concepts, state.slices, state.labels), // r15 (P3/P4 tool_3 compose)
    rounds: state.rounds,
    job: state.job,
    log: state.log.slice(-40),
    models: MODEL_ROLES,
  };
}

/** Run a long model-backed job in the background; the UI polls /api/state for progress. */
function startJob(name, fn) {
  if (state.job.running) throw Object.assign(new Error('another job is running'), { status: 409 });
  state.job = { running: true, stage: name, detail: '', error: null, startedAt: Date.now() };
  fn().then(
    () => { state.job = { ...state.job, running: false, stage: `${name}: done` }; log(state, `${name} finished`); },
    (e) => { state.job = { ...state.job, running: false, stage: `${name}: failed`, error: e.message }; log(state, `${name} failed: ${e.message}`); },
  );
}

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};

app.get('/api/state', route(() => publicState()));

// r1: load dataset (sample or uploaded CSV)
app.post('/api/dataset', route((req) => {
  if (state.job.running) throw Object.assign(new Error('a job is running'), { status: 409 });
  const parsed = req.body.sample ? parseCsv(fs.readFileSync(path.join(root, 'data/sample.csv'), 'utf8')) : parseCsv(String(req.body.csv || ''));
  if (!parsed.rows.length) throw new Error('CSV has no rows');
  setDataset(state, parsed);
  log(state, `loaded dataset with ${parsed.rows.length} rows`);
  return publicState();
}));

// P1 human specify: r2
app.post('/api/config', route((req) => {
  const c = { ...state.config, ...req.body };
  const next = {
    seed: String(c.seed || '').slice(0, 200),
    idColumn: state.dataset.columns.includes(c.idColumn) ? c.idColumn : 'id',
    textColumn: state.dataset.columns.includes(c.textColumn) ? c.textColumn : state.config.textColumn,
    batchSize: Math.max(2, Math.min(200, Number(c.batchSize) || DEFAULT_CONFIG.batchSize)),
    maxConceptsPerRound: Math.max(1, Math.min(12, Number(c.maxConceptsPerRound) || DEFAULT_CONFIG.maxConceptsPerRound)),
    rounds: Math.max(1, Math.min(5, Number(c.rounds) || DEFAULT_CONFIG.rounds)),
    threshold: Math.max(0, Math.min(1, Number(c.threshold ?? DEFAULT_CONFIG.threshold))),
  };
  state.config = next;
  state.configVersion += 1;
  return publicState();
}));

// P1 tool_1 select -> P2 loop
app.post('/api/run', route(() => { startJob('induction', () => P.runInduction(state)); return publicState(); }));

// P4: r17 slice spec -> r14_2
app.post('/api/slices', route((req) => {
  const spec = { groupBy: req.body.groupBy || '', filterColumn: req.body.filterColumn || '', filterValue: req.body.filterValue ?? '' };
  for (const col of [spec.groupBy, spec.filterColumn]) if (col && !state.dataset.columns.includes(col)) throw new Error(`unknown column ${col}`);
  state.sliceSpec = spec;
  state.slices = makeSlices(state.dataset.rows, spec, state.config.idColumn);
  return publicState();
}));

// P6 / P7 drill-downs
app.get('/api/concepts/:id/detail', route((req) => P.conceptDetail(state, req.params.id)));
app.get('/api/slices/:id/detail', route((req) => P.sliceDetail(state, req.params.id)));

// P8 author concept, P9 edit concept (background jobs: they call the scoring model)
app.post('/api/concepts', route((req) => {
  P.validateConcept(req.body);
  startJob('add concept', () => P.addConcept(state, req.body));
  return publicState();
}));
app.put('/api/concepts/:id', route((req) => {
  P.validateConcept(req.body);
  startJob('edit concept', () => P.editConcept(state, req.params.id, { name: req.body.name, prompt: req.body.prompt }));
  return publicState();
}));

// P10 merge, P11 split (short model calls; awaited)
app.post('/api/concepts/merge', route((req) => P.suggestMerge(state, req.body.ids || [])));
app.post('/api/concepts/:id/split', route((req) => P.suggestSplit(state, req.params.id)));

// P12 threshold
app.post('/api/threshold', route((req) => { P.setThreshold(state, req.body.threshold); return publicState(); }));

app.get('/api/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="session.json"');
  res.json({ config: state.config, concepts: state.concepts, conceptsHistory: state.conceptsHistory, scores: state.scores, labels: state.labels, extracts: state.extracts, rounds: state.rounds });
});

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X workbench on http://localhost:${port}`));
