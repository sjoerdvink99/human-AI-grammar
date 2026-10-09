import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getState, save, reset, loadSample } from './src/store.js';
import { decomposeRubric, extractEvidence, embedEssays, generateComparison, generateFeedbackDrafts } from './src/models.js';
import { hashText, matchToBaseline, retrievePassages, FEEDBACK_REQUESTS } from './src/tools.js';

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(root, 'public')));

const wrap = (fn) => (req, res) =>
  Promise.resolve().then(() => fn(req, res)).catch((e) => {
    console.error(e);
    res.status(e.status || 500).json({ error: e.message });
  });
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

async function pool(items, n, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }));
  return results;
}

// ---------------- state & setup ----------------
let job = { status: 'idle' };

app.get('/api/state', (req, res) => res.json({ ...getState(), job, feedbackRequests: FEEDBACK_REQUESTS }));

app.post('/api/sample', (req, res) => {
  if (job.status === 'running') return res.status(409).json({ error: 'Analysis running' });
  loadSample();
  res.json({ ok: true });
});

function validateRubric(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.criteria) || !r.criteria.length) throw bad('Rubric needs at least one criterion');
  return {
    title: String(r.title || 'Rubric'),
    task: String(r.task || ''),
    criteria: r.criteria.map((c, i) => {
      if (!c.name) throw bad(`Criterion ${i + 1} needs a name`);
      const maxScore = Number(c.maxScore);
      if (!(maxScore > 0)) throw bad(`Criterion "${c.name}" needs a positive max score`);
      return {
        id: String(c.id || `C${i + 1}`).replace(/[^A-Za-z0-9_-]/g, ''),
        name: String(c.name),
        description: String(c.description || ''),
        maxScore,
        levels: (c.levels || []).map((l) => ({ score: Number(l.score), descriptor: String(l.descriptor || '') })),
      };
    }),
  };
}

const validateTexts = (list, kind) =>
  (list || []).map((e, i) => {
    if (!String(e.text || '').trim()) throw bad(`${kind} ${i + 1} is empty`);
    return { id: String(e.id || `${kind[0].toLowerCase()}${i + 1}`), title: String(e.title || `${kind} ${i + 1}`), author: e.author ? String(e.author) : undefined, text: String(e.text) };
  });

app.put('/api/setup', wrap((req, res) => {
  if (job.status === 'running') throw bad('Analysis running');
  const rubric = validateRubric(req.body.rubric);
  const essays = validateTexts(req.body.essays, 'Essay');
  if (!essays.length) throw bad('Add at least one essay');
  const materials = validateTexts(req.body.materials, 'Material');
  const s = getState();
  const sameRubric = JSON.stringify(s.rubric) === JSON.stringify(rubric);
  const keepIds = new Set(essays.filter((e) => s.essays.find((o) => o.id === e.id && o.text === e.text)).map((e) => e.id));
  const pick = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => keepIds.has(k)));
  reset({
    rubric, essays, materials,
    considerations: sameRubric ? s.considerations : [],
    analyzedRubricHash: sameRubric ? s.analyzedRubricHash : null,
    evidenceSpans: sameRubric ? pick(s.evidenceSpans) : {},
    embeddings: s.embeddings,
    baselineId: keepIds.has(s.baselineId) ? s.baselineId : null,
    comparisons: {},
    scores: sameRubric ? pick(s.scores) : {},
    feedback: pick(s.feedback),
  });
  res.json({ ok: true });
}));

// ---------------- Process 1: decompose + extract ----------------
app.post('/api/analyze', wrap((req, res) => {
  const s = getState();
  if (!s.rubric || !s.essays.length) throw bad('Load a rubric and essays first');
  if (job.status === 'running') throw bad('Analysis already running');
  const force = !!req.body?.force;
  job = { status: 'running', phase: 'decompose', done: 0, total: s.essays.length, errors: [] };
  res.json({ ok: true });

  (async () => {
    const rubricHash = hashText(JSON.stringify(s.rubric));
    if (force || s.analyzedRubricHash !== rubricHash || !s.considerations.length) {
      s.considerations = await decomposeRubric(s.rubric); // [model_1 decompose]~
      s.analyzedRubricHash = rubricHash;
      s.evidenceSpans = {};
      save();
    }
    job.phase = 'extract';
    const todo = s.essays.filter((e) => force || !s.evidenceSpans[e.id]);
    job.done = s.essays.length - todo.length;
    await pool(todo, 3, async (essay) => {
      try {
        s.evidenceSpans[essay.id] = await extractEvidence(s.considerations, essay); // [model_1 extract]
        save();
      } catch (e) {
        job.errors.push(`${essay.title}: ${e.message}`);
      }
      job.done++;
    });
    job.status = job.errors.length ? 'partial' : 'done';
  })().catch((e) => {
    console.error(e);
    job = { ...job, status: 'error', error: e.message };
  });
}));

// ---------------- Process 3: baseline -> embeddings -> similarity ----------------
async function ensureEmbeddings(s) {
  const missing = s.essays.filter((e) => s.embeddings[e.id]?.hash !== hashText(e.text));
  const batches = [];
  for (let i = 0; i < missing.length; i += 6) batches.push(missing.slice(i, i + 6));
  await pool(batches, 3, async (batch) => {
    const vecs = await embedEssays(batch); // [model_2 translate]
    for (const v of vecs) {
      const essay = batch.find((e) => e.id === v.essayId);
      s.embeddings[v.essayId] = { hash: hashText(essay.text), vector: v.vector };
    }
  });
  save();
}

function similarity(s) {
  if (!s.baselineId || !s.embeddings[s.baselineId]) return [];
  const others = s.essays.filter((e) => s.embeddings[e.id]).map((e) => ({ essayId: e.id, vector: s.embeddings[e.id].vector }));
  return matchToBaseline(s.embeddings[s.baselineId].vector, others); // [tool_2 match]
}

app.post('/api/baseline', wrap(async (req, res) => {
  const s = getState();
  if (!s.essays.find((e) => e.id === req.body.essayId)) throw bad('Unknown essay');
  s.baselineId = req.body.essayId; // [human select] baseline_essay_1
  save();
  await ensureEmbeddings(s);
  res.json({ baselineId: s.baselineId, similarityScores: similarity(s) });
}));

app.get('/api/similarity', (req, res) => {
  const s = getState();
  const fresh = s.essays.every((e) => s.embeddings[e.id]?.hash === hashText(e.text));
  res.json({ baselineId: s.baselineId, similarityScores: fresh ? similarity(s) : [], stale: !fresh });
});

// ---------------- Process 4: comparison ----------------
app.post('/api/comparison', wrap(async (req, res) => {
  const s = getState();
  const current = s.essays.find((e) => e.id === req.body.currentId);
  const baseline = s.essays.find((e) => e.id === req.body.baselineId);
  if (!current || !baseline) throw bad('Select a current essay and a baseline essay');
  if (current.id === baseline.id) throw bad('The current essay is the baseline');
  const text = await generateComparison(current, baseline); // [model_1 generate]~
  s.comparisons[`${current.id}|${baseline.id}`] = text;
  save();
  res.json({ comparison: text });
}));

// ---------------- Process 5: scores ----------------
app.put('/api/scores/:essayId', wrap((req, res) => {
  const s = getState();
  if (!s.essays.find((e) => e.id === req.params.essayId)) throw bad('Unknown essay');
  const scores = {};
  for (const c of s.rubric.criteria) {
    const v = req.body[c.id];
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > c.maxScore) throw bad(`${c.name}: score must be 0–${c.maxScore}`);
    scores[c.id] = n;
  }
  s.scores[req.params.essayId] = scores;
  save();
  res.json({ scores });
}));

// ---------------- Process 6: retrieval, drafts, record ----------------
function checkRequest(body) {
  const essaySnippets = (body.essaySnippets || []).map(String).filter(Boolean);
  const rubricSnippets = (body.rubricSnippets || []).map(String).filter(Boolean);
  if (!essaySnippets.length) throw bad('Select at least one essay snippet');
  if (!FEEDBACK_REQUESTS[body.feedbackRequest]) throw bad('Choose a feedback type');
  return { essaySnippets, rubricSnippets, feedbackRequest: body.feedbackRequest };
}

app.post('/api/retrieve', wrap((req, res) => {
  const r = checkRequest(req.body);
  const query = [...r.essaySnippets, ...r.rubricSnippets, FEEDBACK_REQUESTS[r.feedbackRequest]].join(' ');
  res.json({ retrievedPassages: retrievePassages(query, getState().materials) }); // [tool_3 match]
}));

app.post('/api/feedback/drafts', wrap(async (req, res) => {
  const r = checkRequest(req.body);
  const retrievedPassages = (req.body.retrievedPassages || []).map((p) => ({ title: String(p.title), text: String(p.text) }));
  const drafts = await generateFeedbackDrafts({ ...r, requestLabel: FEEDBACK_REQUESTS[r.feedbackRequest], retrievedPassages }); // [model_1 generate]~
  res.json({ feedbackDrafts: drafts });
}));

app.post('/api/feedback', wrap((req, res) => {
  const s = getState();
  const { essayId, text, original, aiSimilarity, feedbackRequest, essaySnippets } = req.body;
  if (!s.essays.find((e) => e.id === essayId)) throw bad('Unknown essay');
  if (!String(text || '').trim()) throw bad('Feedback is empty');
  const entry = {
    id: `f${Date.now()}`,
    text: String(text).trim(),
    original: String(original || ''),
    aiSimilarity: Number(aiSimilarity),
    feedbackRequest,
    essaySnippets: essaySnippets || [],
    recordedAt: new Date().toISOString(),
  };
  (s.feedback[essayId] ||= []).push(entry); // [tool_1 execute] -> recorded_feedback_1
  save();
  res.json({ recordedFeedback: entry });
}));

app.delete('/api/feedback/:essayId/:id', wrap((req, res) => {
  const s = getState();
  s.feedback[req.params.essayId] = (s.feedback[req.params.essayId] || []).filter((f) => f.id !== req.params.id);
  save();
  res.json({ ok: true });
}));

const PORT = Number(process.env.PORT || 3000);
if (!getState().rubric) loadSample();
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
