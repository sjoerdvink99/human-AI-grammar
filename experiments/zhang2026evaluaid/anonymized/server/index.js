import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save, reset, validateRubric } from './store.js';
import { decomposeAspects, extractEvidence, explainPassage, draftReviews } from './model1.js';
import { embedTexts, FACETS } from './model2.js';
import { cosineMatch, retrieveExemplars } from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error(e);
  res.status(400).json({ error: e.message });
});
const docById = (id) => {
  const d = load().documents.find((x) => x.id === id);
  if (!d) throw new Error('Unknown document');
  return d;
};

app.get('/api/state', (req, res) => res.json({ ...load(), facets: FACETS, analysis: analysisJob }));
app.post('/api/reset', (req, res) => res.json(reset()));

// r1 rubric
app.put('/api/rubric', wrap((req, res) => {
  const s = load();
  s.rubric = validateRubric(req.body);
  save();
  res.json(s.rubric);
}));

// r2 documents*
app.post('/api/documents', wrap((req, res) => {
  const { title, text } = req.body || {};
  if (!title?.trim() || !text?.trim()) throw new Error('A document needs a title and text');
  const s = load();
  const doc = { id: `d${Date.now().toString(36)}`, title: title.trim(), text: text.replace(/\r\n/g, '\n') };
  s.documents.push(doc);
  save();
  res.json(doc);
}));
app.delete('/api/documents/:id', wrap((req, res) => {
  const s = load();
  s.documents = s.documents.filter((d) => d.id !== req.params.id);
  s.evidence = s.evidence.filter((e) => e.docId !== req.params.id);
  save();
  res.json({ ok: true });
}));

// ---- Process 1: [model_1 decompose]~ then [model_1 extract], run as a background job ----
let analysisJob = { status: 'idle', done: 0, total: 0, error: null };
app.post('/api/analyze', wrap(async (req, res) => {
  if (analysisJob.status === 'running') throw new Error('Analysis already running');
  const s = load();
  if (!s.documents.length) throw new Error('Add documents first');
  analysisJob = { status: 'running', phase: 'decompose', done: 0, total: s.documents.length, error: null };
  res.json(analysisJob);
  try {
    const aspects = await decomposeAspects(s.rubric, s.documents); // r3*
    s.aspects = aspects;
    s.evidence = [];
    save();
    analysisJob.phase = 'extract';
    const queue = [...s.documents];
    const worker = async () => {
      while (queue.length) {
        const doc = queue.shift();
        try {
          const spans = await extractEvidence(aspects, doc); // r4*
          spans.forEach((sp, i) => s.evidence.push({ id: `${doc.id}-e${i}`, ...sp }));
        } catch (e) {
          analysisJob.error = `Extraction failed for "${doc.title}": ${e.message}`;
        }
        analysisJob.done++;
        save();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    analysisJob.status = 'done';
  } catch (e) {
    analysisJob = { ...analysisJob, status: 'error', error: e.message };
  }
}));

// ---- Process 3: [model_2 translate] -> [tool_2 match] ----
app.post('/api/similarity', wrap(async (req, res) => {
  const { passage } = req.body || {};
  if (!passage?.trim()) throw new Error('Select a passage first');
  const docs = load().documents;
  const vectors = await embedTexts([passage, ...docs.map((d) => d.text)]);
  const passageVector = vectors[0];            // r10
  const documentVectors = vectors.slice(1);    // r11*
  const similarities = cosineMatch(passageVector, documentVectors, docs); // r12*
  res.json({ passageVector, similarities, facets: FACETS });
}));

// ---- Process 4: [model_1 generate]~ ----
app.post('/api/explain', wrap(async (req, res) => {
  const { docId, passage } = req.body || {};
  if (!passage?.trim()) throw new Error('Select a passage first');
  res.json({ explanation: await explainPassage(docById(docId), passage) }); // r14
}));

// ---- Process 5: [human evaluate] -> r15 scores* ----
app.put('/api/scores/:docId', wrap((req, res) => {
  const s = load();
  docById(req.params.docId);
  const out = {};
  for (const c of s.rubric.criteria) {
    const v = req.body?.[c.id];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < c.scale.min || n > c.scale.max) throw new Error(`Score for ${c.name} must be between ${c.scale.min} and ${c.scale.max}`);
    out[c.id] = n;
  }
  s.scores[req.params.docId] = out;
  save();
  res.json(out);
}));

// r16 review bank*
app.post('/api/bank', wrap((req, res) => {
  const { recommendation, text } = req.body || {};
  if (!RECOMMENDATIONS.includes(recommendation) || !text?.trim()) throw new Error('Bank entry needs a recommendation and text');
  const s = load();
  const entry = { id: `b${Date.now().toString(36)}`, recommendation, text: text.trim() };
  s.reviewBank.push(entry);
  save();
  res.json(entry);
}));
app.delete('/api/bank/:id', wrap((req, res) => {
  const s = load();
  s.reviewBank = s.reviewBank.filter((b) => b.id !== req.params.id);
  save();
  res.json({ ok: true });
}));

// ---- Process 6 ----
export const RECOMMENDATIONS = ['accept', 'minor revision', 'major revision', 'reject']; // r19 domain
function reviewInput(body) {
  const strengths = (body?.strengths || []).map(String).filter(Boolean);
  const weaknesses = (body?.weaknesses || []).map(String).filter(Boolean);
  const recommendation = body?.recommendation;
  if (!RECOMMENDATIONS.includes(recommendation)) throw new Error('Choose a recommendation');
  if (!strengths.length && !weaknesses.length) throw new Error('Mark at least one strength or weakness');
  return { strengths, weaknesses, recommendation };
}
// [tool_3 match] -> r20 exemplars*
app.post('/api/exemplars', wrap((req, res) => {
  res.json({ exemplars: retrieveExemplars(load().reviewBank, reviewInput(req.body)) });
}));
// [model_1 generate]~ -> r21 drafts*
app.post('/api/drafts', wrap(async (req, res) => {
  const input = reviewInput(req.body);
  const exemplars = Array.isArray(req.body.exemplars) ? req.body.exemplars : [];
  res.json({ drafts: await draftReviews({ ...input, exemplars }) });
}));
// [tool_1 execute] -> r25 final review (server side: persist the approved review)
app.post('/api/reviews', wrap((req, res) => {
  const { docId, text, verdict } = req.body || {};
  if (verdict !== 'approve') throw new Error('Only approved reviews can be submitted');
  if (!text?.trim()) throw new Error('Review text is empty');
  const s = load();
  const doc = docById(docId);
  const final = { id: `r${Date.now().toString(36)}`, docId, title: doc.title, text: text.trim(), submittedAt: new Date().toISOString() };
  s.finalReviews.push(final);
  save();
  res.json(final);
}));

const PORT = Number(process.env.PORT || 3000);
if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => console.log(`Review workspace on http://localhost:${PORT}`));
}
export default app;
