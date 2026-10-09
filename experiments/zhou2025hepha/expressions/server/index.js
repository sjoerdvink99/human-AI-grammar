import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load, save, reset, addImage, imagePath, IMAGE_DIR, ROOT } from './store.js';
import { extractFeatures } from './extract.js';
import { learnRules, parseRules, formatRules, applyRules } from './rules.js';
import { evaluateRules, predicateImportance } from './evaluate.js';
import { recommendImages } from './recommend.js';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/images', express.static(IMAGE_DIR));
// the rule DSL module is shared with the browser so the rule table can edit the text directly
app.get('/lib/rules.js', (_req, res) => res.type('application/javascript').sendFile(path.join(ROOT, 'server', 'rules.js')));
const upload = multer({ dest: path.join(os.tmpdir(), 'systemx-uploads') });

const P = () => load();
const poolFeatures = (p) => Object.fromEntries(p.images.filter((i) => p.features[i.id]).map((i) => [i.id, p.features[i.id]]));
const holdoutFeatures = (p) => Object.fromEntries(p.holdoutImages.filter((i) => p.features[i.id]).map((i) => [i.id, p.features[i.id]]));
const schemaOf = (p) => ({ classes: p.classes, predicates: p.predicateConfig.predicates.map((x) => x.name) });
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

app.get('/api/state', (_req, res) => res.json(P()));

// ---------------------------------------------------------------- dataset setup
app.post('/api/reset', (_req, res) => res.json(reset()));

const SAMPLE_PREDICATES = [
  { name: 'num_circles', type: 'count', question: 'How many circles are in the image?' },
  { name: 'num_squares', type: 'count', question: 'How many squares are in the image?' },
  { name: 'num_triangles', type: 'count', question: 'How many triangles are in the image?' },
  { name: 'num_red', type: 'count', question: 'How many red shapes are in the image?' },
  { name: 'num_green', type: 'count', question: 'How many green shapes are in the image?' },
  { name: 'has_red_circle', type: 'boolean', question: 'Is there a red circle in the image?' },
  { name: 'dominant_color', type: 'category', options: ['red', 'green', 'blue', 'yellow', 'mixed'], question: 'Which color covers most of the shapes (mixed if tied)?' },
];

app.post('/api/sample', (_req, res) => {
  const sample = path.join(ROOT, 'sample');
  if (!fs.existsSync(path.join(sample, 'pool'))) return bad(res, 'Run `npm run sample` first to generate the sample dataset.');
  const p = reset();
  p.classes = fs.readdirSync(path.join(sample, 'holdout')).sort();
  for (const f of fs.readdirSync(path.join(sample, 'pool')).sort()) addImage(path.join(sample, 'pool', f), f, 'pool');
  for (const c of p.classes)
    for (const f of fs.readdirSync(path.join(sample, 'holdout', c)).sort()) addImage(path.join(sample, 'holdout', c, f), f, 'holdout', c);
  p.predicateConfig = { predicates: SAMPLE_PREDICATES.map((x) => ({ ...x })) };
  save();
  res.json(p);
});

app.put('/api/classes', (req, res) => {
  const classes = [...new Set((req.body.classes || []).map((c) => String(c).trim()).filter((c) => /^[A-Za-z0-9_-]+$/.test(c)))];
  if (!classes.length) return bad(res, 'Give at least one class name (letters, digits, _ or -).');
  const p = P();
  p.classes = classes;
  save();
  res.json(p);
});

app.post('/api/upload/:set', upload.array('files'), (req, res) => {
  const p = P();
  const set = req.params.set === 'holdout' ? 'holdout' : 'pool';
  const label = req.body.label;
  if (set === 'holdout' && !p.classes.includes(label)) return bad(res, 'Holdout images need a known class label.');
  for (const f of req.files || []) {
    if (/^image\/(png|jpeg|gif|webp)$/.test(f.mimetype)) addImage(f.path, f.originalname, set, label);
    fs.rmSync(f.path, { force: true });
  }
  save();
  res.json(p);
});

app.delete('/api/images/:id', (req, res) => {
  const p = P();
  const id = req.params.id;
  for (const key of ['images', 'holdoutImages']) {
    const im = p[key].find((i) => i.id === id);
    if (im) { fs.rmSync(imagePath(im.file), { force: true }); p[key] = p[key].filter((i) => i.id !== id); }
  }
  delete p.holdoutLabels[id]; delete p.features[id]; delete p.manualLabels[id]; delete p.autoLabels[id];
  save();
  res.json(p);
});

// ---------------------------------------------------------------- process 1
// [human specify] predicate_config + extractor_config
app.put('/api/config', (req, res) => {
  const p = P();
  const preds = req.body.predicateConfig?.predicates ?? [];
  const seen = new Set();
  for (const x of preds) {
    if (!/^[a-z_][a-z0-9_]*$/.test(x.name || '')) return bad(res, `Predicate name "${x.name}" must be snake_case.`);
    if (seen.has(x.name)) return bad(res, `Duplicate predicate "${x.name}".`);
    seen.add(x.name);
    if (!['boolean', 'count', 'category'].includes(x.type)) return bad(res, `Predicate ${x.name}: unknown type.`);
    if (!x.question?.trim()) return bad(res, `Predicate ${x.name}: write the question the model should answer.`);
    if (x.type === 'category' && !(x.options || []).filter(Boolean).length) return bad(res, `Predicate ${x.name}: list its options.`);
  }
  p.predicateConfig = {
    predicates: preds.map((x) => ({
      name: x.name, type: x.type, question: x.question.trim(),
      ...(x.type === 'category' ? { options: x.options.map((o) => String(o).trim()).filter(Boolean) } : {}),
    })),
  };
  const e = req.body.extractorConfig || {};
  p.extractorConfig = {
    batchSize: Math.min(10, Math.max(1, Number(e.batchSize) || 4)),
    concurrency: Math.min(8, Math.max(1, Number(e.concurrency) || 3)),
    model: String(e.model || '').trim(),
    extraInstructions: String(e.extraInstructions || ''),
  };
  save();
  res.json(p);
});

// [model extract]~ -> visual_features + holdout_features
app.post('/api/extract', async (req, res) => {
  const p = P();
  if (p.extraction.status === 'running') return bad(res, 'Extraction already running.');
  const preds = p.predicateConfig.predicates;
  if (!preds.length) return bad(res, 'Specify at least one predicate first.');
  const all = [...p.images, ...p.holdoutImages];
  const todo = req.body.mode === 'all' ? all
    : all.filter((im) => !p.features[im.id] || preds.some((x) => p.features[im.id][x.name] === undefined || p.features[im.id][x.name] === null));
  p.extraction = { status: 'running', done: 0, total: todo.length, errors: [], startedAt: Date.now() };
  save();
  res.json(p);
  try {
    await extractFeatures(
      todo.map((im) => ({ ...im, path: imagePath(im.file) })), preds, p.extractorConfig,
      (id, values, errors) => {
        p.features[id] = values;
        if (errors.length) p.featureErrors[id] = errors; else delete p.featureErrors[id];
        p.extraction.done++;
        save();
      },
      (msg) => { p.extraction.errors.push(msg); save(); },
    );
    // keep only predicates that are still configured
    for (const id of Object.keys(p.features))
      p.features[id] = Object.fromEntries(preds.map((x) => [x.name, p.features[id][x.name] ?? null]));
    p.extraction.status = 'done';
  } catch (e) {
    p.extraction.status = 'failed';
    p.extraction.errors.push(e.message);
  }
  if (p.rules.length) recompute(p);
  save();
});

// ---------------------------------------------------------------- processes 2 + 3
// [human select] happens in the browser; [human assign] -> manual_labels
app.post('/api/labels', (req, res) => {
  const p = P();
  const { ids = [], label = null } = req.body;
  if (label !== null && !p.classes.includes(label)) return bad(res, `Unknown class ${label}`);
  for (const id of ids) {
    if (!p.images.some((i) => i.id === id)) continue;
    if (label === null) delete p.manualLabels[id]; else p.manualLabels[id] = label;
  }
  save();
  res.json(p);
});

/** tool assign -> tool evaluate -> tool select, from the current rules. */
function recompute(p) {
  p.autoLabels = applyRules(p.rules, poolFeatures(p));
  p.ruleAccuracy = evaluateRules(p.rules, holdoutFeatures(p), p.holdoutLabels, p.autoLabels, p.manualLabels);
  p.recommended = recommendImages({
    images: p.images, features: p.features, manualLabels: p.manualLabels, rules: p.rules,
    autoLabels: p.autoLabels, ruleAccuracy: p.ruleAccuracy, predicates: p.predicateConfig.predicates,
  });
  p.importance = predicateImportance(p.rules, p.predicateConfig.predicates, holdoutFeatures(p), p.holdoutLabels);
}

function pushRound(p, source) {
  p.rounds.push({
    round: p.rounds.length + 1, at: new Date().toISOString(), source,
    nManual: Object.keys(p.manualLabels).length,
    manualLabels: { ...p.manualLabels },
    rulesText: p.rulesText,
    overall: p.ruleAccuracy?.overall,
  });
}

// [tool generate] -> rules, then [tool assign] [tool evaluate] [tool select]
app.post('/api/learn', (req, res) => {
  const p = P();
  const labeled = Object.keys(p.manualLabels).filter((id) => p.features[id]);
  if (!labeled.length) return bad(res, 'Label at least one image that has extracted features.');
  const maxDepth = Math.min(6, Math.max(1, Number(req.body.maxDepth) || 4));
  p.rules = learnRules(p.manualLabels, p.features, p.predicateConfig.predicates, { maxDepth });
  p.rulesText = formatRules(p.rules);
  recompute(p);
  pushRound(p, 'learned');
  save();
  res.json(p);
});

// ---------------------------------------------------------------- process 4
// [tool evaluate] -> predicate_importance
app.post('/api/importance', (_req, res) => {
  const p = P();
  p.importance = predicateImportance(p.rules, p.predicateConfig.predicates, holdoutFeatures(p), p.holdoutLabels);
  save();
  res.json(p);
});

function parseOrFail(p, text, res) {
  try { return parseRules(text, schemaOf(p)); } catch (e) { bad(res, e.message); return null; }
}

// [human modify] -> rules_3; preview runs [tool assign] + [tool evaluate] without committing
app.post('/api/rules/preview', (req, res) => {
  const p = P();
  const rules = parseOrFail(p, String(req.body.rulesText || ''), res);
  if (!rules) return;
  // carry training support over from rules with identical text
  const supportByText = Object.fromEntries(p.rules.map((r) => [formatRules([{ ...r, enabled: true }]), r.support]));
  for (const r of rules) r.support = supportByText[formatRules([{ ...r, enabled: true }])];
  const autoLabels = applyRules(rules, poolFeatures(p));
  const ruleAccuracy = evaluateRules(rules, holdoutFeatures(p), p.holdoutLabels, autoLabels, p.manualLabels);
  const changed = Object.keys(autoLabels).filter((id) => (p.autoLabels[id]?.label ?? null) !== autoLabels[id].label);
  res.json({ rules, autoLabels, ruleAccuracy, changed });
});

// accept the edited rules: loop back to rules_1 / auto_labels_1 / rule_accuracy_1
app.post('/api/rules/accept', (req, res) => {
  const p = P();
  const rules = parseOrFail(p, String(req.body.rulesText || ''), res);
  if (!rules) return;
  const supportByText = Object.fromEntries(p.rules.map((r) => [formatRules([{ ...r, enabled: true }]), r.support]));
  for (const r of rules) r.support = supportByText[formatRules([{ ...r, enabled: true }])];
  p.rules = rules;
  p.rulesText = formatRules(rules);
  recompute(p);
  pushRound(p, 'edited');
  save();
  res.json(p);
});

// restore the rules of an earlier round (comparison / revert)
app.post('/api/rules/restore', (req, res) => {
  const p = P();
  const r = p.rounds.find((x) => x.round === Number(req.body.round));
  if (!r) return bad(res, 'No such round.');
  p.rules = parseRules(r.rulesText);
  p.rulesText = r.rulesText;
  recompute(p);
  pushRound(p, `restored round ${r.round}`);
  save();
  res.json(p);
});

const port = Number(process.env.PORT) || 3000;
if (process.env.NODE_ENV !== 'test')
  app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
export default app;
