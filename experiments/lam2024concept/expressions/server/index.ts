// HTTP API. Each route is annotated with the design process and step it implements.
import express from 'express';
import multer from 'multer';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { guessColumns, loadSample, parseCsv, rowsToDocs } from './dataset.ts';
import { mergeConcepts, newId, runInduction, scoreConcept, selectInductionExamples, splitConcept } from './pipeline.ts';
import { assignMatches, judgmentsToScores } from './scoring.ts';
import { computePrevalence, defaultSlices, describeFilter, sliceDocIds } from './slices.ts';
import type { Concept, Session, Settings, SliceFilter } from './types.ts';

const SESSION_FILE = 'data/session.json';
const PORT = Number(process.env.PORT ?? 3001);

const DEFAULT_SETTINGS: Settings = {
  textColumn: '',
  idColumn: '',
  sliceColumns: [],
  seed: '',
  maxInductionExamples: 24,
  iterations: 2,
  conceptsPerCluster: 2,
  bulletsPerDoc: 2,
  threshold: 0.75,
  models: { model_1: 'haiku', model_2: 'sonnet', model_4: 'sonnet' },
  randomSeed: 42,
};

function emptySession(): Session {
  return {
    datasetName: '', columns: [], rawRows: [], dataset: [], settings: { ...DEFAULT_SETTINGS },
    inductionExamples: [], concepts: [], quotes: {}, judgments: [], scores: {}, matches: {},
    slices: [], rounds: [], status: { running: false, step: 'idle', log: [] },
  };
}

let session: Session = existsSync(SESSION_FILE) ? JSON.parse(readFileSync(SESSION_FILE, 'utf8')) : emptySession();
session.status.running = false;

function save() {
  mkdirSync('data', { recursive: true });
  writeFileSync(SESSION_FILE, JSON.stringify(session));
}
function log(msg: string) {
  console.log(msg);
  session.status.step = msg;
  session.status.log.push(`${new Date().toLocaleTimeString()}  ${msg}`);
}

function loadRows(name: string, columns: string[], rows: Record<string, string>[]) {
  session = emptySession();
  session.datasetName = name;
  session.columns = columns;
  session.rawRows = rows;
  Object.assign(session.settings, guessColumns(columns, rows));
  rebuildDataset();
}
function rebuildDataset() {
  session.dataset = rowsToDocs(session.rawRows, session.settings);
  session.slices = defaultSlices(session.dataset, session.settings.sliceColumns);
}

/** Matrix data: tool_3 compose (slices + prevalence). */
function publicState() {
  const s = session;
  return {
    datasetName: s.datasetName,
    columns: s.columns,
    dataset: s.dataset,
    settings: s.settings,
    inductionExamples: s.inductionExamples,
    concepts: s.concepts,
    slices: s.slices.map((sl) => ({ ...sl, description: describeFilter(sl.filter, s.concepts) })),
    prevalence: computePrevalence(s.concepts, s.slices, s.dataset, s.matches),
    rounds: s.rounds.map((r) => ({ round: r.round, examples: r.inductionExamples.length, bullets: r.pooledBullets.length, clusters: new Set(r.clusterMemberships.filter((m) => m >= 0)).size, proposed: r.proposedConcepts.map((c) => c.name) })),
    status: s.status,
  };
}

const app = express();
app.use(express.json({ limit: '20mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const guard = (fn: express.RequestHandler): express.RequestHandler => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};
const requireIdle: express.RequestHandler = (_req, res, next) => {
  if (session.status.running) return res.status(409).json({ error: 'Concept induction is still running.' });
  next();
};

app.get('/api/state', (_req, res) => res.json(publicState()));

// P1 start: load dataset_1 (CSV upload or the bundled sample).
app.post('/api/dataset', requireIdle, upload.single('file'), guard((req, res) => {
  if (req.file) {
    const { columns, rows } = parseCsv(req.file.buffer.toString('utf8'));
    if (!columns.length || !rows.length) return res.status(400).json({ error: 'CSV has no header or rows.' });
    loadRows(req.file.originalname, columns, rows);
  } else {
    const s = loadSample();
    loadRows(s.name, s.columns, s.rows);
  }
  save();
  res.json(publicState());
}));

// P1 human specify settings_1 (before a run) / P12 human modify settings -> tool_1 assign.
app.post('/api/settings', requireIdle, guard((req, res) => {
  const prev = session.settings;
  const next: Settings = { ...prev, ...req.body, models: { ...prev.models, ...(req.body.models ?? {}) } };
  next.threshold = Math.min(1, Math.max(0, Number(next.threshold)));
  next.maxInductionExamples = Math.max(2, Math.round(Number(next.maxInductionExamples)));
  next.iterations = Math.max(1, Math.min(5, Math.round(Number(next.iterations))));
  next.conceptsPerCluster = Math.max(1, Math.min(4, Math.round(Number(next.conceptsPerCluster))));
  next.bulletsPerDoc = Math.max(1, Math.min(4, Math.round(Number(next.bulletsPerDoc))));
  if (!session.columns.includes(next.textColumn)) return res.status(400).json({ error: 'Unknown text column.' });
  session.settings = next;
  const columnsChanged = prev.textColumn !== next.textColumn || prev.idColumn !== next.idColumn || prev.sliceColumns.join() !== next.sliceColumns.join();
  if (columnsChanged) {
    if (session.concepts.length && (prev.textColumn !== next.textColumn || prev.idColumn !== next.idColumn))
      return res.status(400).json({ error: 'Text/id columns cannot change after concepts exist; reload the dataset.' });
    const custom = session.slices.filter((s) => s.custom);
    rebuildDataset();
    session.slices.push(...custom);
  }
  // P12 tool_1 assign: recompute matches from unchanged scores with the new threshold.
  session.matches = assignMatches(session.scores, next.threshold);
  save();
  res.json(publicState());
}));

// P1 tool_1 select + P2 loop (asynchronous; the client polls /api/state).
app.post('/api/run', requireIdle, guard((_req, res) => {
  if (!session.dataset.length) return res.status(400).json({ error: 'Load a dataset first.' });
  session.concepts = [];
  session.judgments = [];
  session.scores = {};
  session.matches = {};
  session.quotes = {};
  session.rounds = [];
  session.slices = session.slices.filter((s) => s.filter.kind !== 'concept');
  session.inductionExamples = selectInductionExamples(session, 1);
  session.status = { running: true, step: 'starting', log: [] };
  log(`tool_1 select — ${session.inductionExamples.length} induction examples sampled`);
  res.json(publicState());
  runInduction(session, log, save)
    .then(() => log(`Done — ${session.concepts.length} concepts.`))
    .catch((e) => {
      session.status.error = (e as Error).message;
      log(`Error: ${(e as Error).message}`);
    })
    .finally(() => {
      session.status.running = false;
      save();
    });
}));

// P4 human specify slice_filter -> tool_3 select (slices_2) -> compose (prevalence_2).
app.post('/api/slices', requireIdle, guard((req, res) => {
  const f = req.body.filter as SliceFilter;
  const label = String(req.body.label ?? '').trim();
  if (!f || !['meta', 'text', 'concept'].includes(f.kind)) return res.status(400).json({ error: 'Invalid filter.' });
  if (f.kind === 'text' && !f.contains?.trim()) return res.status(400).json({ error: 'Enter text to search for.' });
  session.slices.push({ id: newId('s'), label: label || describeFilter(f, session.concepts), filter: f, custom: true });
  save();
  res.json(publicState());
}));
app.delete('/api/slices/:id', requireIdle, guard((req, res) => {
  session.slices = session.slices.filter((s) => !(s.custom && s.id === req.params.id));
  save();
  res.json(publicState());
}));

/** tool_3 extract for a concept: provenance, matching examples, per-slice prevalence. */
function conceptDetail(c: Concept, judgments = session.judgments, matches = session.matches) {
  const docById = new Map(session.dataset.map((d) => [d.id, d]));
  const js = judgments.filter((j) => j.conceptId === c.id);
  const rows = js
    .map((j) => ({ ...j, text: docById.get(j.docId)?.text ?? '', matched: matches[c.id]?.[j.docId] === 1, score: judgmentsToScores([j])[c.id][j.docId] }))
    .sort((a, b) => b.score - a.score);
  return {
    concept: c,
    provenance: {
      source: c.source,
      round: c.round,
      sourceBullets: c.sourceBullets,
      examples: c.exampleIds.map((id) => ({ id, text: docById.get(id)?.text ?? '', quotes: session.quotes[id] ?? [] })),
    },
    matchingExamples: rows,
    prevalence: computePrevalence([c], session.slices, session.dataset, matches),
  };
}

// P6 human select concept -> tool_3 extract -> compose detail view.
app.get('/api/concepts/:id', guard((req, res) => {
  const c = session.concepts.find((x) => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'No such concept.' });
  res.json(conceptDetail(c));
}));

// P7 human select slice -> tool_3 extract -> compose detail view.
app.get('/api/slices/:id', guard((req, res) => {
  const sl = session.slices.find((x) => x.id === req.params.id);
  if (!sl) return res.status(404).json({ error: 'No such slice.' });
  const ids = new Set(sliceDocIds(sl.filter, session.dataset, session.matches));
  const examples = session.dataset
    .filter((d) => ids.has(d.id))
    .map((d) => ({ ...d, scores: Object.fromEntries(session.concepts.map((c) => [c.id, session.scores[c.id]?.[d.id] ?? null])) }));
  res.json({
    slice: { ...sl, description: describeFilter(sl.filter, session.concepts) },
    examples,
    prevalence: computePrevalence(session.concepts, [sl], session.dataset, session.matches),
  });
}));

function validateDraft(body: any): { name: string; prompt: string } | string {
  const name = String(body?.name ?? '').trim();
  const prompt = String(body?.prompt ?? '').trim();
  if (!name) return 'Concept name is required.';
  if (prompt.length < 8) return 'Concept criterion is required.';
  return { name, prompt };
}

// P8 human specify custom_concept -> model_1 evaluate -> tool_1 translate/assign -> tool_3 compose (concepts_3).
app.post('/api/concepts', requireIdle, guard(async (req, res) => {
  const draft = validateDraft(req.body);
  if (typeof draft === 'string') return res.status(400).json({ error: draft });
  const source = ['custom', 'merged', 'split', 'edited'].includes(req.body.source) ? req.body.source : 'custom';
  const c: Concept = { id: newId('c'), ...draft, exampleIds: req.body.exampleIds ?? [], sourceBullets: req.body.sourceBullets ?? [], source, round: 0, version: 1 };
  session.status = { ...session.status, running: true };
  try {
    log(`model_1 evaluate — scoring custom concept "${c.name}"`);
    const js = await scoreConcept(c, session.dataset, session.settings);
    session.judgments.push(...js);
    session.scores = judgmentsToScores(session.judgments);
    session.matches = assignMatches(session.scores, session.settings.threshold);
    session.concepts.push(c);
    log(`tool_3 compose — "${c.name}" added to the matrix`);
  } finally {
    session.status.running = false;
    save();
  }
  res.json({ state: publicState(), conceptId: c.id });
}));

// P9 tool_3 extract editable concept (client) -> human modify -> model_1 evaluate -> translate/assign -> compose edited view.
app.post('/api/concepts/:id/test-edit', requireIdle, guard(async (req, res) => {
  const orig = session.concepts.find((x) => x.id === req.params.id);
  if (!orig) return res.status(404).json({ error: 'No such concept.' });
  const draft = validateDraft(req.body);
  if (typeof draft === 'string') return res.status(400).json({ error: draft });
  const edited: Concept = { ...orig, ...draft, source: 'edited', version: orig.version + 1 };
  session.status = { ...session.status, running: true };
  try {
    log(`model_1 evaluate — scoring edited concept "${edited.name}"`);
    const js = await scoreConcept(edited, session.dataset, session.settings);
    const scores = judgmentsToScores(js);
    const matches = assignMatches(scores, session.settings.threshold);
    log(`tool_3 compose — edited concept view ready`);
    res.json({ edited: conceptDetail(edited, js, matches), original: conceptDetail(orig) });
  } finally {
    session.status.running = false;
  }
}));

// P10 human select merge_selection -> model_4 compose~.
app.post('/api/merge', requireIdle, guard(async (req, res) => {
  const ids: string[] = req.body.ids ?? [];
  const selected = session.concepts.filter((c) => ids.includes(c.id));
  if (selected.length < 2) return res.status(400).json({ error: 'Select at least two concepts to merge.' });
  res.json({ merged: await mergeConcepts(selected, session.settings) });
}));

// P11 human select split_selection -> model_4 decompose~.
app.post('/api/split', requireIdle, guard(async (req, res) => {
  const c = session.concepts.find((x) => x.id === req.body.id);
  if (!c) return res.status(400).json({ error: 'Select one concept to split.' });
  res.json({ subconcepts: await splitConcept(c, session.settings) });
}));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static('dist'));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: 'dist' }));
}

app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
