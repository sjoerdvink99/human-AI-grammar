// HTTP API for System X. Each route names the design process/transformation it implements.
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { loadState, saveState, emptyState, newId, PALETTE } from './state.js';
import { trainRound, maybeAutoTrain, curate, addEvidence, reviewView, extractAll, RETRAIN_EVERY } from './pipeline.js';
import { reviseCodebook } from './codebook.js';
import { matchText, matchesText, makeMatchContext, parsePattern, softSet } from './tools/match.js';
import { wordnetSynonyms } from './tools/nlp.js';
import { agglomerative, keywordLabel, groupBySignature, rankReviews } from './tools/cluster.js';
import { embedTexts } from './models/embed.js';
import { predictCodesWithLM } from './models/classify.js';
import { parseDataset } from './dataset.js';

const app = express();
app.use(express.json({ limit: '5mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

let state = loadState();
extractAll(state);
const commit = () => saveState(state);

const view = () => ({
  datasetName: state.datasetName,
  codebook: state.codebook,
  codebookVersions: state.codebookVersions.map(({ version, at, codes }) => ({ version, at, names: codes.map((c) => c.name) })),
  reviews: reviewView(state),
  model: {
    round: state.model.round,
    trainedAt: state.model.trainedAt,
    trigger: state.model.trigger,
    candidates: state.model.candidates,
    prediction: state.model.prediction,
    weights: state.model.weights,
    history: state.model.history,
  },
  curation: state.curation,
  softMatch: state.softMatch,
  sinceTrain: state.sinceTrain,
  retrainEvery: RETRAIN_EVERY,
  lastEvidence: state.lastEvidence,
});

const route = (fn) => async (req, res) => {
  try {
    const extra = await fn(req, res);
    if (res.headersSent) return;
    res.json({ ...(extra || {}), state: view() });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};

app.get('/api/state', route(() => ({})));

// Load reviews_1 (sample or uploaded CSV/TXT). Starts a fresh project.
app.post('/api/dataset', upload.single('file'), route((req) => {
  let name, texts;
  if (req.file) {
    name = req.file.originalname;
    texts = parseDataset(req.file.buffer.toString('utf8'), name);
  } else {
    name = 'sample_reviews.csv';
    texts = parseDataset(fs.readFileSync(path.resolve('data/sample_reviews.csv'), 'utf8'), name);
  }
  if (!texts.length) throw new Error('No text items found in file');
  state = emptyState();
  state.datasetName = name;
  state.reviews = texts.slice(0, 2000).map((text, i) => ({ id: `r${i + 1}`, text }));
  extractAll(state);
  commit();
}));

// Process 1 — [human generate] codebook_1
app.post('/api/codes', route((req) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new Error('Code name is required');
  if (state.codebook.codes.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new Error('A code with this name exists');
  state.codebook.codes.push({ id: newId(state, 'c'), name, description: String(req.body.description || ''), color: PALETTE[state.codebook.codes.length % PALETTE.length] });
  commit();
}));

// Process 1/2 — [human assign] annotations (label 1 = has code, -1 = does not, 0 = clear)
app.post('/api/annotations', route((req) => {
  const { reviewId, codeId, label } = req.body;
  if (!state.reviews.some((r) => r.id === reviewId) || !state.codebook.codes.some((c) => c.id === codeId)) throw new Error('unknown review or code');
  const existing = state.annotations.find((a) => a.reviewId === reviewId && a.codeId === codeId);
  state.annotations = state.annotations.filter((a) => a !== existing);
  if (label === 1 || label === -1) {
    state.annotations.push({ reviewId, codeId, label, at: Date.now() });
    if (!existing || existing.label !== label) state.sinceTrain += 1;
  }
  const retrained = maybeAutoTrain(state);
  commit();
  return { retrained };
}));

// Process 2 — on-demand retraining
app.post('/api/train', route(() => { trainRound(state, 'manual'); commit(); }));

// Process 3 — [human select] pin / remove → [model_1 train] → [model_1 assign]
app.post('/api/curate', route((req) => { curate(state, req.body); commit(); }));

// Process 4 — [human select] evidence_span → [tool_1 generate] candidate_patterns_2
app.post('/api/evidence', route((req) => {
  const { reviewId, codeId, start, end, polarity } = req.body;
  const r = state.reviews.find((x) => x.id === reviewId);
  if (!r || !state.codebook.codes.some((c) => c.id === codeId)) throw new Error('unknown review or code');
  if (!(end > start)) throw new Error('empty selection');
  const pol = polarity > 0 ? 1 : -1;
  // the highlighted reason also records the judgement it explains
  const ann = state.annotations.find((a) => a.reviewId === reviewId && a.codeId === codeId);
  if (!ann) { state.annotations.push({ reviewId, codeId, label: pol, at: Date.now() }); state.sinceTrain += 1; }
  else ann.label = pol;
  const candidates = addEvidence(state, { reviewId, codeId, start, end, polarity: pol });
  commit();
  return { candidates };
}));

// Process 5 — soft-match synonyms: read / [human modify] → [tool_2 match] revised_matches
app.get('/api/softmatch/:anchor', route((req) => {
  const a = req.params.anchor.toLowerCase();
  return { anchor: a, synonyms: state.softMatch[a] ?? wordnetSynonyms(a), wordnet: wordnetSynonyms(a), edited: a in state.softMatch };
}));
app.post('/api/softmatch', route((req) => {
  const anchor = String(req.body.anchor).toLowerCase();
  if (req.body.reset) delete state.softMatch[anchor];
  else state.softMatch[anchor] = [...new Set((req.body.synonyms || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean))];
  const ctx = makeMatchContext(state.softMatch);
  const key = req.body.key;
  const revisedMatches = key
    ? state.reviews.map((r) => ({ reviewId: r.id, spans: matchText(key, r.text, ctx) })).filter((m) => m.spans.length)
    : [];
  commit();
  return { revisedMatches, synonyms: [...softSet(anchor, state.softMatch)].filter((w) => w !== anchor) };
}));

// Process 6 — [human select] selected_pattern → [tool_2 match] matching_items
app.post('/api/patterns/match', route((req) => {
  const key = String(req.body.key || '');
  parsePattern(key);
  const ctx = makeMatchContext(state.softMatch);
  const matchingItems = state.reviews.map((r) => ({ reviewId: r.id, spans: matchText(key, r.text, ctx) })).filter((m) => m.spans.length);
  return { key, matchingItems };
}));

// Process 7 — revise the codebook
app.post('/api/codebook', route((req) => { const out = reviseCodebook(state, req.body); commit(); return out; }));

// Processes 8, 9, 10 — grouping
app.post('/api/group', route(async (req) => {
  const mode = req.body.mode;
  if (mode === 'semantic') {
    // [model_2 translate] review_embeddings → [tool_3 assign] semantic_groups
    const vecs = await embedTexts(state.reviews.map((r) => r.text));
    const k = Math.max(2, Math.min(+req.body.k || Math.round(Math.sqrt(state.reviews.length / 2)), 30));
    const clusters = agglomerative(vecs, k);
    return {
      groups: clusters.map((idx, i) => {
        const ids = idx.map((j) => state.reviews[j].id);
        return { id: `g${i}`, label: keywordLabel(idx.map((j) => state.reviews[j].text)), reviewIds: ids };
      }),
    };
  }
  if (mode === 'prediction') {
    // [model_3 assign] prediction_groups
    if (!state.annotations.some((a) => a.label > 0)) throw new Error('Annotate some items first');
    const pred = await predictCodesWithLM({ reviews: state.reviews, codes: state.codebook.codes, annotations: state.annotations });
    const groups = new Map();
    for (const r of state.reviews) {
      const c = pred.get(r.id) ?? 'none';
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c).push(r.id);
    }
    return {
      groups: [...groups.entries()]
        .map(([c, ids]) => ({ id: c, codeId: c === 'none' ? null : c, label: state.codebook.codes.find((x) => x.id === c)?.name ?? 'No code predicted', reviewIds: ids }))
        .sort((a, b) => (a.id === 'none') - (b.id === 'none') || b.reviewIds.length - a.reviewIds.length),
    };
  }
  if (mode === 'pattern') {
    // [tool_2 match] pattern_matches → [tool_3 assign] pattern_groups
    const keys = [...new Set(Object.values(state.model.candidates).flat().map((p) => p.key))];
    if (!keys.length) throw new Error('No patterns synthesized yet — train first');
    const ctx = makeMatchContext(state.softMatch);
    const els = keys.map((k) => [k, parsePattern(k)]);
    // limit to prediction patterns plus top candidates to keep signatures readable
    const pred = new Set(Object.values(state.model.prediction).flat().map((p) => p.key));
    const use = els.filter(([k]) => pred.has(k));
    const patternMatches = state.reviews.map((r) => ({ reviewId: r.id, keys: use.filter(([, e]) => matchesText(e, r.text, ctx)).map(([k]) => k) }));
    return { groups: groupBySignature(patternMatches) };
  }
  throw new Error('unknown mode');
}));

// Process 11 — [human specify] ranking_strategy → [tool_3 rank] ranked_reviews
app.post('/api/rank', route((req) => {
  const { codeId, strategy } = req.body;
  const probs = state.model.probs[codeId];
  if (!probs) throw new Error('No predictions for this code yet — train first');
  if (!['positive', 'negative', 'uncertain'].includes(strategy)) throw new Error('unknown strategy');
  const ranked = rankReviews(state.reviews.map((r) => r.id), new Map(Object.entries(probs)), strategy);
  return { ranked, probs };
}));

// static frontend (after `npm run build`)
const dist = path.resolve('web/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = +process.env.PORT || 3001;
app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
