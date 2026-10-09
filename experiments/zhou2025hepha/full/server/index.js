import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save, emptyState, FILES_DIR } from './store.js';
import { extractFeatures } from './extract.js';
import { induceRules } from './foil.js';
import { applyRules, evaluateAccuracy, recommendImages, predicateImportance, restat } from './labeling.js';
import { compileFacts, norm, parseRules, formatClause } from './rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '200mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/files', express.static(FILES_DIR));

let state = load();
const SETS = { pool: 'images', holdout: 'holdoutImages' };

const publicState = () => {
  const { ruleAccuracy, ...rest } = state;
  return { ...rest, ruleAccuracy, ruleTexts: state.rules.map(formatClause) };
};

const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? publicState());
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};

// ---------- process 1: [human specify] ----------

function addImage(set, filename, buf) {
  const safe = path.basename(filename).replace(/[^A-Za-z0-9._-]/g, '_');
  const dir = path.join(FILES_DIR, set);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, safe), buf);
  const id = `${set}/${safe}`;
  const list = state[SETS[set]];
  if (!list.find((i) => i.id === id)) list.push({ id, filename: safe, url: `/files/${id}` });
  return id;
}

function ensureClasses(labels) {
  const cls = state.predicateConfig.classes;
  for (const l of labels) if (l && !cls.includes(norm(l))) cls.push(norm(l));
}

function parseCsvLabels(csv) {
  const out = {};
  for (const line of String(csv).split(/\r?\n/)) {
    const [f, l] = line.split(',').map((s) => s?.trim());
    if (!f || !l || (f === 'filename' && l === 'label')) continue;
    out[`holdout/${path.basename(f)}`] = norm(l);
  }
  return out;
}

app.get('/api/state', wrap(() => publicState()));

app.post('/api/images', wrap((req) => {
  const { set, files } = req.body;
  if (!SETS[set]) throw new Error('set must be pool or holdout');
  for (const f of files ?? []) addImage(set, f.name, Buffer.from(f.data, 'base64'));
  save(state);
}));

app.delete('/api/images/:set', wrap((req) => {
  const set = req.params.set;
  if (!SETS[set]) throw new Error('unknown set');
  for (const im of state[SETS[set]]) {
    fs.rmSync(path.join(FILES_DIR, im.id), { force: true });
    delete state.visualFeatures[im.id];
    delete state.holdoutFeatures[im.id];
    delete state.manualLabels[im.id];
    delete state.holdoutLabels[im.id];
  }
  state[SETS[set]] = [];
  save(state);
}));

app.post('/api/holdout-labels', wrap((req) => {
  const labels = req.body.csv ? parseCsvLabels(req.body.csv) : req.body.labels ?? {};
  for (const [id, l] of Object.entries(labels)) {
    if (!state.holdoutImages.find((i) => i.id === id)) continue;
    if (l) state.holdoutLabels[id] = norm(l);
    else delete state.holdoutLabels[id];
  }
  ensureClasses(Object.values(state.holdoutLabels));
  save(state);
}));

app.put('/api/config', wrap((req) => {
  const { predicateConfig, extractorConfig } = req.body;
  if (predicateConfig) {
    const clean = (xs) =>
      (xs ?? []).map((t) => ({ name: norm(t.name ?? t), description: String(t.description ?? '').trim() })).filter((t) => t.name);
    state.predicateConfig = {
      classes: [...new Set((predicateConfig.classes ?? []).map(norm).filter(Boolean))],
      objectTypes: clean(predicateConfig.objectTypes),
      attributes: clean(predicateConfig.attributes),
      relations: clean(predicateConfig.relations),
      sceneAttributes: clean(predicateConfig.sceneAttributes),
    };
    ensureClasses(Object.values(state.holdoutLabels));
  }
  if (extractorConfig) state.extractorConfig = { ...state.extractorConfig, ...extractorConfig };
  save(state);
}));

app.post('/api/demo', wrap(() => {
  const demo = path.join(ROOT, 'demo');
  if (!fs.existsSync(path.join(demo, 'images'))) throw new Error('Run `npm run demo-data` first to create demo/');
  state = emptyState();
  fs.rmSync(FILES_DIR, { recursive: true, force: true });
  for (const f of fs.readdirSync(path.join(demo, 'images')).filter((f) => f.endsWith('.png')))
    addImage('pool', f, fs.readFileSync(path.join(demo, 'images', f)));
  for (const f of fs.readdirSync(path.join(demo, 'holdout')).filter((f) => f.endsWith('.png')))
    addImage('holdout', f, fs.readFileSync(path.join(demo, 'holdout', f)));
  Object.assign(state.holdoutLabels, parseCsvLabels(fs.readFileSync(path.join(demo, 'holdout', 'labels.csv'), 'utf8')));
  ensureClasses(Object.values(state.holdoutLabels));
  const t = (name, description = '') => ({ name, description });
  state.predicateConfig = {
    ...state.predicateConfig,
    objectTypes: [t('circle'), t('square'), t('triangle'), t('star')],
    attributes: [t('red'), t('blue'), t('green'), t('orange'), t('purple'), t('large', 'clearly bigger than the other shapes')],
    relations: [
      t('above', 'subject is higher in the image than object and they overlap horizontally'),
      t('left_of', 'subject is to the left of object'),
      t('inside', 'subject lies within the outline of object'),
      t('touching', 'outlines touch or share an edge'),
    ],
    sceneAttributes: [t('crowded', 'four or more shapes in the image')],
  };
  save(state);
}));

// ---------- process 1: [model extract]~ ----------

app.post('/api/extract', wrap((req) => {
  if (state.job?.status === 'running') throw new Error('extraction already running');
  const pc = state.predicateConfig;
  if (!pc.objectTypes.length) throw new Error('Define at least one object type predicate first');
  if (!state.images.length) throw new Error('Upload images first');
  const all = req.body?.all;
  const items = [
    ...state.images.filter((i) => all || !state.visualFeatures[i.id]).map((i) => ({ id: i.id, path: i.id, set: 'pool' })),
    ...state.holdoutImages.filter((i) => all || !state.holdoutFeatures[i.id]).map((i) => ({ id: i.id, path: i.id, set: 'holdout' })),
  ];
  state.job = { kind: 'extract', status: 'running', done: 0, total: items.length, errors: {} };
  state.featureErrors = {};
  const job = state.job;
  extractFeatures(items, {
    cwd: FILES_DIR,
    predicateConfig: pc,
    extractorConfig: state.extractorConfig,
    onProgress: (done) => (job.done = done),
    onResult: (id, f) => {
      if (id.startsWith('holdout/')) state.holdoutFeatures[id] = f;
      else state.visualFeatures[id] = f;
    },
    onError: (id, msg) => (state.featureErrors[id] = msg),
  })
    .then(() => { job.status = 'done'; save(state); })
    .catch((e) => { job.status = 'error'; job.error = e.message; save(state); });
}));

// ---------- processes 2 & 3: [human assign] ----------

app.post('/api/labels', wrap((req) => {
  const { imageIds, label } = req.body;
  for (const id of imageIds ?? []) {
    if (!state.images.find((i) => i.id === id)) continue;
    if (label) state.manualLabels[id] = norm(label);
    else delete state.manualLabels[id];
  }
  ensureClasses(Object.values(state.manualLabels));
  save(state);
}));

// ---------- processes 2 & 3: [tool generate] → [tool assign] → [tool evaluate] → [tool select] ----------

const trainingExamples = () =>
  Object.entries(state.manualLabels)
    .filter(([id]) => state.visualFeatures[id])
    .map(([id, label]) => ({ id, label, facts: compileFacts(state.visualFeatures[id]) }));

const labeledForImportance = () => [
  ...trainingExamples(),
  ...Object.entries(state.holdoutLabels)
    .filter(([id]) => state.holdoutFeatures[id])
    .map(([id, label]) => ({ id, label, facts: compileFacts(state.holdoutFeatures[id]) })),
];

function evaluateAndRecord(kind) {
  state.autoLabels = applyRules(state.rules, state.visualFeatures); // [tool assign]
  state.ruleAccuracy = evaluateAccuracy(state.rules, state.holdoutFeatures, state.holdoutLabels, state.predicateConfig.classes); // [tool evaluate]
  state.history.push({
    version: state.history.length + 1,
    kind,
    at: new Date().toISOString(),
    rules: state.rules,
    banned: state.banned,
    manualLabelCount: Object.keys(state.manualLabels).length,
    accuracy: { perClass: state.ruleAccuracy.perClass, overall: state.ruleAccuracy.overall },
  });
}

app.post('/api/learn', wrap(() => {
  const examples = trainingExamples();
  if (!examples.length) throw new Error('Label some images (with extracted features) first');
  const locked = state.rules.filter((r) => r.locked);
  state.rules = induceRules(examples, state.predicateConfig, { locked, banned: state.banned }); // [tool generate]
  evaluateAndRecord('learn');
  state.recommendedImages = recommendImages(state.visualFeatures, state.autoLabels, state.manualLabels); // [tool select]
  state.predicateImportance = null;
  save(state);
}));

// ---------- process 4 ----------

app.post('/api/importance', wrap(() => {
  state.predicateImportance = predicateImportance(state.rules, labeledForImportance(), state.predicateConfig); // [tool evaluate]
  save(state);
}));

app.post('/api/rules/preview', wrap((req) => {
  // [human modify] result arrives as rule text (one clause per line) or as structured clauses
  const { text, rules, banned } = req.body;
  const pc = state.predicateConfig;
  let parsed;
  if (typeof text === 'string') parsed = parseRules(text, pc);
  else {
    const asText = (rules ?? []).map((r) => `${r.locked ? '@locked ' : ''}${formatClause(r)}`).join('\n');
    parsed = parseRules(asText, pc);
  }
  if (Array.isArray(banned)) state.banned = [...new Set(banned)];
  const withIds = parsed.map((c, i) => ({ ...c, id: rules?.[i]?.id ?? `e${Date.now().toString(36)}${i}` }));
  state.rules = restat(withIds, trainingExamples());
  evaluateAndRecord('edit'); // [tool assign] + [tool evaluate]
  state.predicateImportance = predicateImportance(state.rules, labeledForImportance(), pc);
  save(state);
}));

app.post('/api/revert', wrap((req) => {
  const h = state.history.find((x) => x.version === req.body.version);
  if (!h) throw new Error('no such version');
  state.rules = restat(h.rules, trainingExamples());
  state.banned = h.banned ?? [];
  evaluateAndRecord(`revert to v${h.version}`);
  state.predicateImportance = predicateImportance(state.rules, labeledForImportance(), state.predicateConfig);
  save(state);
}));

app.post('/api/reset', wrap(() => {
  fs.rmSync(FILES_DIR, { recursive: true, force: true });
  state = emptyState();
  save(state);
}));

const PORT = process.env.PORT || 5173;
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
