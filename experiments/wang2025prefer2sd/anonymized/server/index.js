// HTTP server: holds the single-user application state and exposes one endpoint per human step / pipeline run.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './vec.js';
import { loadR1, runProcess1 } from './process1.js';
import { matchR12, normalizeR13, runSearchRound } from './process2.js';
import { assignR19, runAssistRound } from './process3.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, 'data', 'state.json');
const SAMPLE = { name: 'Sample: fictional emblems', csv: path.join(ROOT, 'data/sample/emblems.csv'), images: path.join(ROOT, 'data/sample/images') };

let state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : null;
let job = { running: false, message: '', error: null, kind: null };
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state));

function loadDataset({ name, csv, images }) {
  const { r1, r2 } = loadR1(parseCsv(fs.readFileSync(csv, 'utf8')), images);
  state = { dataset: { name, images }, r1, r2, r9: [], r10: [], search: null, labeling: null };
  save();
}

function need(cond, msg) {
  if (!cond) { const e = new Error(msg); e.status = 409; throw e; }
}

function runJob(kind, fn) {
  need(!job.running, 'another step is still running');
  job = { running: true, message: 'starting', error: null, kind };
  fn((m) => (job.message = m))
    .then(() => { job = { running: false, message: 'done', error: null, kind }; save(); })
    .catch((e) => { console.error(e); job = { running: false, message: '', error: e.message, kind }; save(); });
}

const rowsOf = (ids) => {
  const set = new Set(ids);
  return state.r7.rows.filter((r) => set.has(r.id));
};

const app = express();
app.use(express.json({ limit: '80mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const h = (fn) => (req, res) => {
  try { const out = fn(req, res); res.json(out ?? { ok: true }); }
  catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};

app.get('/api/state', h(() => ({ state: state && { ...state, r2: state.r2.map((x) => ({ id: x.id, url: `/images/${encodeURIComponent(x.id)}` })) }, job })));

app.get('/images/:id', (req, res) => {
  const img = state?.r2.find((x) => x.id === req.params.id);
  if (!img) return res.status(404).end();
  res.sendFile(img.file);
});

// ----- Process 1 -----------------------------------------------------------
app.post('/api/dataset/sample', h(() => { need(!job.running, 'busy'); loadDataset(SAMPLE); }));

app.post('/api/dataset/upload', h((req) => {
  need(!job.running, 'busy');
  const { csv, images = [], name = 'Uploaded dataset' } = req.body;
  need(typeof csv === 'string' && csv.length, 'csv text missing');
  const dir = path.join(ROOT, 'data', 'uploads', String(Date.now()));
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'table.csv'), csv);
  for (const im of images) fs.writeFileSync(path.join(dir, 'images', path.basename(im.name)), Buffer.from(im.data, 'base64'));
  loadDataset({ name, csv: path.join(dir, 'table.csv'), images: path.join(dir, 'images') });
}));

app.post('/api/p1/run', h(() => {
  need(state?.r1, 'load a dataset first');
  runJob('p1', (p) => runProcess1(state, p).then(() => { state.r9 = []; state.r10 = []; state.search = null; state.labeling = null; }));
}));

// P1.6 / P1.7 human select: working set (r9) and focus set (r10)
app.post('/api/select', h((req) => {
  need(state?.r7, 'build the map first');
  const { kind, ids = [] } = req.body;
  need(kind === 'r9' || kind === 'r10', 'kind must be r9 or r10');
  state[kind] = rowsOf(ids);
  save();
}));

// ----- Process 2 -----------------------------------------------------------
// P2.1 human select (query from the focus set) + P2.2 tool_3 match
app.post('/api/p2/query', h((req) => {
  need(state?.r10?.some((r) => r.id === req.body.id), 'the query must come from the focus set (r10)');
  const r11 = state.r7.rows.find((r) => r.id === req.body.id);
  state.search = { r11, r12: matchR12(state.r7, r11.id), rounds: [] };
  save();
}));

// P2.3 human specify / P2.9 human modify -> P2.4..P2.8
app.post('/api/p2/run', h((req) => {
  need(state?.search?.r12, 'choose a query item first');
  const r13 = normalizeR13(req.body.r13, state.r7);
  const s = state.search;
  runJob('p2', (p) => runSearchRound(s.r11, s.r12, r13, p).then((round) => s.rounds.push(round)));
}));

// ----- Process 3 -----------------------------------------------------------
const lastRound = (s) => s?.rounds?.[s.rounds.length - 1];
function ensureLabeling() {
  need(state?.r9?.length, 'select a working set (r9) on the map first');
  need(lastRound(state.search)?.r18, 'run a search (process 2) first: labeling starts from r11, r13 and r18');
  state.labeling ||= { labelSet: [], r19: [], r19History: [], assist: [], r25: null, review: null };
  return state.labeling;
}

// P3.1 human assign (and label-set edits)
app.post('/api/p3/labels', h((req) => {
  const L = ensureLabeling();
  if (Array.isArray(req.body.labelSet)) {
    L.labelSet = [...new Set(req.body.labelSet.map((s) => String(s).trim()).filter(Boolean))];
    L.r19 = L.r19.filter((x) => L.labelSet.includes(x.label));
  }
  if (Array.isArray(req.body.edits)) {
    L.r19 = assignR19(state.r9, L.r19, req.body.edits, L.labelSet);
    L.r19History.push({ at: new Date().toISOString(), via: 'label table', r19: L.r19 });
  }
  save();
}));

// P3.2..P3.5
app.post('/api/p3/assist', h(() => {
  const L = ensureLabeling();
  need(L.r19.length, 'label at least one item first');
  runJob('p3', (p) => runAssistRound(state.r9, L.r19, L.labelSet, p).then((round) => { L.assist.push(round); L.r25 = null; L.review = null; }));
}));

// P3.6 human select (review item from r23) + P3.7 tool_3 match
app.post('/api/p3/review', h((req) => {
  const L = ensureLabeling();
  const r23 = L.assist.at(-1)?.r23 || [];
  need(r23.some((x) => x.id === req.body.id), 'the review item must come from the model\'s review list (r23)');
  L.r25 = state.r9.find((r) => r.id === req.body.id);
  L.review = { r12: matchR12(state.r7, L.r25.id), rounds: [] };
  save();
}));

// P3.8 human specify -> P3.9..P3.13
app.post('/api/p3/review/run', h((req) => {
  const L = ensureLabeling();
  need(L.review, 'pick a review item first');
  const r13 = normalizeR13(req.body.r13, state.r7);
  runJob('p3review', (p) => runSearchRound(L.r25, L.review.r12, r13, p).then((round) => L.review.rounds.push(round)));
}));

// P3.14 human assign -> back to r9 + r19
app.post('/api/p3/review/assign', h((req) => {
  const L = ensureLabeling();
  need(L.r25 && lastRound(L.review)?.r18, 'run the review search first');
  const { label, ids = [] } = req.body;
  const allowed = new Set([L.r25.id, ...lastRound(L.review).r17.map((r) => r.id)]);
  const inR9 = new Set(state.r9.map((r) => r.id));
  const edits = [...new Set([L.r25.id, ...ids])].filter((id) => allowed.has(id) && inR9.has(id)).map((id) => ({ id, label }));
  L.r19 = assignR19(state.r9, L.r19, edits, L.labelSet);
  L.r19History.push({ at: new Date().toISOString(), via: `review of ${L.r25.id}`, r19: L.r19 });
  L.r25 = null;
  L.review = null;
  save();
}));

app.post('/api/reset', h(() => { need(!job.running, 'busy'); state = null; if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE); }));

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
