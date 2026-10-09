import express from 'express';
import path from 'node:path';
import { listTables, loadTable, saveUpload, extractMetadata } from './data.js';
import { model1Select, model1Expand, selectValid } from './pipeline.js';
import { composeSpec, specToProps, propsToSpec } from './compose.js';
import { STEPS, STEP_SCHEMAS, validateStep, extractPrefix, MARKS, AGG_OPS, FILTER_OPS, CHANNELS, COUNT_FIELD } from './steps.js';
import { loadModel, modelSummary } from './fewshot.js';
import * as T from './training.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.resolve('public')));
for (const pkg of ['vega', 'vega-lite', 'vega-embed']) app.use(`/vendor/${pkg}`, express.static(path.resolve(`node_modules/${pkg}/build`)));

const h = (fn) => async (req, res) => {
  try { res.json(await fn(req)); } catch (e) { console.error(e.message); res.status(400).json({ error: e.message }); }
};
const metaFor = (id) => extractMetadata(loadTable(id));

app.get('/api/vocab', h(() => ({ STEPS, MARKS, AGG_OPS, FILTER_OPS, CHANNELS, COUNT_FIELD, STEP_SCHEMAS })));

// r1
app.get('/api/tables', h(() => listTables()));
app.post('/api/tables', h((req) => ({ id: saveUpload(req.body.filename, req.body.text) })));
app.get('/api/tables/:id/rows', (req, res) => {
  try { res.json(loadTable(req.params.id).rows); } catch (e) { res.status(404).json({ error: e.message }); }
});
// P1 tool_2 extract: r1 -> r3
app.get('/api/tables/:id/meta', h((req) => metaFor(req.params.id)));

// P1 model_1 select: r1+r2+r3+r4 -> r5_1*
app.post('/api/p1/select', h(async (req) => {
  const query = String(req.body.query || '').trim();
  if (!query) throw new Error('write a request first');
  return { candidates: await model1Select({ meta: metaFor(req.body.table), query }) };
}));
// P1/P3 model_1 expand: r5_k* -> r5_k+1*  (P3: r14/r15_k -> r15_k+1, maxOptions 1)
app.post('/api/p1/expand', h(async (req) => ({
  candidates: await model1Expand({ meta: metaFor(req.body.table), query: String(req.body.query || ''), candidates: req.body.candidates, maxOptions: req.body.maxOptions || 2 }),
})));
// P1 tool_2 select: r5_6* -> r6*
app.post('/api/p1/select-valid', h((req) => ({ candidates: selectValid(req.body.candidates, metaFor(req.body.table)) })));
// tool_2 compose: r6* -> r7* (P1), r11_3 -> r12_2 (P3)
app.post('/api/compose', h((req) => {
  const meta = metaFor(req.body.table);
  return { specs: req.body.steps.map((s) => composeSpec(s, meta)) };
}));
// P3 human_2 modify validation + tool_2 extract: r11_2 + r13 -> r14
app.post('/api/p3/prefix', h((req) => {
  const { steps, step, table } = req.body;
  const meta = metaFor(table);
  const prefix = extractPrefix(steps, step);
  const before = { ...prefix };
  delete before[step];
  const errs = validateStep(step, prefix[step], before, meta);
  if (errs.length) throw new Error(`edited ${step} is invalid: ${errs.join('; ')}`);
  return { prefix };
}));
// P4 tool_2 translate: r12 -> r16 and r16_2 -> r12_3
app.post('/api/p4/to-props', h((req) => ({ props: specToProps(req.body.spec) })));
app.post('/api/p4/to-spec', h((req) => ({ spec: propsToSpec(req.body.props, req.body.table) })));

// P5
app.get('/api/training/seeds', h(() => T.loadSeeds().map((s) => ({ ...s, spec: composeSpec(s.steps, metaFor(s.table)) }))));
app.get('/api/training/default-instruction', h(() => ({ instruction: T.DEFAULT_INSTRUCTION })));
app.post('/api/training/generate', h(async (req) => ({ items: await T.model2Generate(req.body) })));
app.post('/api/training/merge', h((req) => ({ items: T.mergeGenerated(req.body.a, req.body.b) })));
app.post('/api/training/compose', h((req) => ({ set: T.composeTrainingSet(req.body.accepted || []) })));
app.get('/api/training/set', h(() => T.loadTrainingSet()));

// P6
app.get('/api/training/config', h(() => ({ text: T.loadConfig() })));
app.put('/api/training/config', h((req) => { T.saveConfig(req.body.text); return { ok: true }; }));
app.post('/api/training/train', h(() => {
  const { counts, model } = T.runTraining();
  return { counts, model: modelSummary(model) };
}));
app.get('/api/model', h(() => modelSummary(loadModel())));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
