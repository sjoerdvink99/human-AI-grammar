// Process orchestration. Each exported function implements one process of design.json.
const store = require('./store');
const { extractAll } = require('./nlp');
const P = require('./patterns');
const M = require('./model');
const C = require('./cluster');

/** Expand a character span to whole words so evidence never cuts a token in half. */
function snapToWords(text, start, end) {
  start = Math.max(0, Math.min(text.length, Number(start) || 0));
  end = Math.max(start, Math.min(text.length, Number(end) || 0));
  const w = /[\p{L}\p{N}'$]/u;
  while (start > 0 && w.test(text[start - 1]) && w.test(text[start])) start--;
  while (end < text.length && end > 0 && w.test(text[end - 1]) && w.test(text[end])) end++;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

// tool_2 extract (shared by every process that needs linguistic_features_1)
function features(st) { return extractAll(st.reviews.rows); }

function rescore(items, ctx) {
  return items.map((p) => ({ ...p, ...P.scoreFor(p.pattern, p.codeId, ctx) }));
}

/** Pattern firings per review for a set of patterns. */
function firingsFor(patterns, reviews, feats) {
  const firings = new Map(reviews.map((r) => [r.id, new Set()]));
  for (const p of patterns) for (const id of P.matchedReviewIds(p.pattern, reviews, feats)) firings.get(id).add(p.id);
  return firings;
}

/** model_1 train + model_1 assign over a set of patterns (shared by processes 2, 3 and 7). */
async function trainAndAssign({ reviews, codes, annotations, patterns, feats }) {
  const firings = firingsFor(patterns, reviews, feats);
  const { sets } = P.labelSets(annotations, codes);
  const matrix = {};
  for (const c of codes) {
    const own = new Set(patterns.filter((p) => p.codeId === c.id).map((p) => p.id));
    const row = (rid) => [...firings.get(rid)].filter((id) => own.has(id));
    matrix[c.id] = { pos: [...sets[c.id].pos].filter((id) => firings.has(id)).map(row), neg: [...sets[c.id].neg].filter((id) => firings.has(id)).map(row) };
  }
  const weights = await M.model1Train({ codes, patterns, matrix });              // model_1 train
  const predictions = M.model1Assign({ reviews, codes, patterns, firings, weights }); // model_1 assign
  return { weights, predictions };
}

// ---------------------------------------------------------------------------
// Process 1: human generate codebook, human assign annotations
// ---------------------------------------------------------------------------
function addCode({ name, description = '' }) {
  const st = store.get();
  name = String(name || '').trim();
  if (!name) throw new Error('Code name is required');
  if (st.codebook.codes.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new Error(`Code "${name}" already exists`);
  const code = { id: store.nextId('c'), name, description: String(description).trim(), color: store.colorFor(st.codebook.codes.length) };
  st.codebook.codes.push(code);
  store.save();
  return code;
}

function assignAnnotation({ reviewId, codeId, polarity = 1, span = null }) {
  const st = store.get();
  const review = st.reviews.rows.find((r) => r.id === reviewId);
  const code = st.codebook.codes.find((c) => c.id === codeId);
  if (!review || !code) throw new Error('Unknown review or code');
  polarity = polarity < 0 ? -1 : 1;
  if (span) {
    const { start, end } = snapToWords(review.text, span.start, span.end);
    span = end > start ? { start, end, text: review.text.slice(start, end) } : null;
  }
  // a new label for (review, code) replaces an opposite-polarity one
  st.annotations.items = st.annotations.items.filter((a) => !(a.reviewId === reviewId && a.codeId === codeId && a.polarity !== polarity));
  const dup = st.annotations.items.find((a) => a.reviewId === reviewId && a.codeId === codeId && a.polarity === polarity && JSON.stringify(a.span || null) === JSON.stringify(span));
  if (dup) return dup;
  const a = { id: store.nextId('a'), reviewId, codeId, codeName: code.name, polarity, span, createdAt: Date.now() };
  st.annotations.items.push(a);
  store.save();
  return a;
}

function removeAnnotation(id) {
  const st = store.get();
  st.annotations.items = st.annotations.items.filter((a) => a.id !== id);
  store.save();
}

// ---------------------------------------------------------------------------
// Process 2: extract -> generate -> select -> train -> assign -> match -> (human assign loop)
// ---------------------------------------------------------------------------
async function runPatternModel() {
  const st = store.get();
  const reviews = st.reviews.rows;
  const codes = st.codebook.codes;
  const annotations = st.annotations.items;
  const feats = features(st);                                                     // tool_2 extract
  const ctx = { reviews, codes, annotations, features: feats };
  const generated = P.generateCandidates(ctx);                                    // tool_1 generate
  // candidates generated from evidence spans (process 4) are kept, re-scored on the new labels
  const spanCands = rescore(st.candidatePatterns.items.filter((p) => p.source === 'span' && codes.some((c) => c.id === p.codeId)), ctx)
    .filter((p) => !generated.some((g) => g.pattern === p.pattern && g.codeId === p.codeId));
  const candidates = [...generated, ...spanCands];
  const pinned = rescore(st.predictionPatterns.items.filter((p) => p.pinned && codes.some((c) => c.id === p.codeId)), ctx);
  const prediction = P.selectPredictionPatterns(candidates, { ...ctx, pinned });  // tool_1 select
  const { weights, predictions } = await trainAndAssign({ reviews, codes, annotations, patterns: prediction, feats }); // model_1 train, assign
  const spans = P.matchSpans(prediction, reviews, feats);                         // tool_2 match

  st.candidatePatterns = { version: st.candidatePatterns.version + 1, items: candidates };
  st.predictionPatterns = { version: st.predictionPatterns.version + 1, items: prediction };
  st.linearWeights = weights;
  st.codePredictions = predictions;
  st.matchedSpans = spans;
  st.lastRun = { process: 2, at: Date.now(), provider: weights.provider, warning: weights.warning || null, annotationsUsed: annotations.length };
  store.save();
  return st.lastRun;
}

/** Human assign closing the loop of process 2: accept or reject a code prediction. */
function decidePrediction({ reviewId, codeId, accept }) {
  return assignAnnotation({ reviewId, codeId, polarity: accept ? 1 : -1 });
}

// ---------------------------------------------------------------------------
// Process 3: human select curated pattern set -> model_1 train -> model_1 assign
// ---------------------------------------------------------------------------
async function runCurated({ patternIds }) {
  const st = store.get();
  const pool = new Map([...st.candidatePatterns.items, ...st.predictionPatterns.items].map((p) => [p.id, p]));
  const curated = [...new Set(patternIds || [])].map((id) => pool.get(id)).filter(Boolean);  // curated_prediction_set_1
  if (!curated.length) throw new Error('Select at least one pattern');
  // patterns chosen from both lists may share a pattern string: keep one per (code, pattern)
  const uniq = [...new Map(curated.map((p) => [`${p.codeId}|${p.pattern}`, p])).values()];
  const feats = features(st);
  const codes = st.codebook.codes.filter((c) => uniq.some((p) => p.codeId === c.id));
  const { weights, predictions } = await trainAndAssign({ reviews: st.reviews.rows, codes, annotations: st.annotations.items, patterns: uniq, feats });
  st.curated = { at: Date.now(), patternIds: uniq.map((p) => p.id), patterns: uniq, weights, predictions };
  store.save();
  return st.curated;
}

// ---------------------------------------------------------------------------
// Process 4: human select evidence span -> tool_1 generate candidate_patterns_2
// ---------------------------------------------------------------------------
function patternsFromSpan({ reviewId, start, end, codeId }) {
  const st = store.get();
  const review = st.reviews.rows.find((r) => r.id === reviewId);
  if (!review) throw new Error('Unknown review');
  if (!st.codebook.codes.some((c) => c.id === codeId)) throw new Error('Choose a code for the evidence span');
  ({ start, end } = snapToWords(review.text, start, end));
  if (!(end > start)) throw new Error('Select some text first');
  const feats = features(st);
  const span = { reviewId, start, end, codeId };
  const fresh = P.generateCandidates({ reviews: st.reviews.rows, codes: st.codebook.codes, annotations: st.annotations.items, features: feats, spanOnly: span, perCode: 12 });
  if (!fresh.length) throw new Error('No pattern could be generated from that selection (try selecting whole words)');
  const rest = st.candidatePatterns.items.filter((p) => !fresh.some((f) => f.pattern === p.pattern && f.codeId === p.codeId));
  st.candidatePatterns = { version: st.candidatePatterns.version + 1, items: [...fresh, ...rest] };   // candidate_patterns_2
  store.save();
  return { evidenceSpan: { ...span, text: review.text.slice(span.start, span.end) }, generated: fresh };
}

// ---------------------------------------------------------------------------
// Process 5: human modify prediction pattern -> tool_2 match -> revised_matches
// ---------------------------------------------------------------------------
function previewPattern({ pattern }) {
  const st = store.get();
  const feats = features(st);
  const matches = P.matchPattern(pattern, st.reviews.rows, feats);  // throws PatternError on bad syntax
  return { pattern, revisedMatches: withPositions(matches, st.reviews.rows) };
}

function withPositions(matches, rows) {
  const index = new Map(rows.map((r, i) => [r.id, i]));
  return matches.map((m) => ({ ...m, row: index.get(m.reviewId), rows: rows.length }));
}

function modifyPredictionPattern({ id, pattern }) {
  const st = store.get();
  const item = st.predictionPatterns.items.find((p) => p.id === id);
  if (!item) throw new Error('Unknown prediction pattern');
  const feats = features(st);
  const matches = P.matchPattern(pattern, st.reviews.rows, feats);
  const ctx = { reviews: st.reviews.rows, codes: st.codebook.codes, annotations: st.annotations.items, features: feats };
  const updated = { ...item, pattern: pattern.trim().replace(/\s+/g, ' '), pinned: true, editedFrom: item.editedFrom || item.pattern, ...P.scoreFor(pattern, item.codeId, ctx) };
  st.predictionPatterns = { version: st.predictionPatterns.version + 1, items: st.predictionPatterns.items.map((p) => (p.id === id ? updated : p)) }; // prediction_patterns_2
  store.save();
  return { pattern: updated, revisedMatches: withPositions(matches, st.reviews.rows) };
}

// ---------------------------------------------------------------------------
// Process 6: human select candidate pattern -> tool_2 match -> matching_items
// ---------------------------------------------------------------------------
function exploreCandidate({ patternId }) {
  const st = store.get();
  const p = [...st.candidatePatterns.items, ...st.predictionPatterns.items].find((x) => x.id === patternId);
  if (!p) throw new Error('Unknown pattern');
  const feats = features(st);
  const matches = P.matchPattern(p.pattern, st.reviews.rows, feats);
  const byReview = new Map();
  for (const m of matches) { if (!byReview.has(m.reviewId)) byReview.set(m.reviewId, []); byReview.get(m.reviewId).push(m); }
  const labels = new Map();
  for (const a of st.annotations.items) if (a.codeId === p.codeId) labels.set(a.reviewId, a.polarity);
  const rows = st.reviews.rows.filter((r) => byReview.has(r.id)).map((r) => ({
    id: r.id, text: r.text, spans: byReview.get(r.id), label: labels.get(r.id) === 1 ? 'positive' : labels.get(r.id) === -1 ? 'negative' : 'unlabelled',
  }));
  return { selectedPattern: p, matchingItems: rows };
}

// ---------------------------------------------------------------------------
// Process 7: human modify codebook (+ reassign patterns) -> tool_1 assign -> generate -> select -> train -> assign
// ops: [{type:'rename',codeId,name} | {type:'describe',codeId,description} | {type:'merge',codeId,intoId}
//       | {type:'delete',codeId} | {type:'add',name,description}]
// reassignments: [{patternId, toCodeId}]
// ---------------------------------------------------------------------------
async function reviseCodebook({ ops = [], reassignments = [] }) {
  const st = store.get();
  const old = st.codebook;
  const codes = old.codes.map((c) => ({ ...c }));
  const mergeMap = {};
  for (const op of ops) {
    const c = codes.find((x) => x.id === op.codeId);
    if (op.type === 'add') {
      const name = String(op.name || '').trim();
      if (!name || codes.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new Error(`Invalid or duplicate code name "${name}"`);
      codes.push({ id: op.id || store.nextId('c'), name, description: op.description || '', color: store.colorFor(codes.length) });
    } else if (!c) throw new Error(`Unknown code ${op.codeId}`);
    else if (op.type === 'rename') {
      const name = String(op.name || '').trim();
      if (!name || codes.some((x) => x !== c && x.name.toLowerCase() === name.toLowerCase())) throw new Error(`Invalid or duplicate code name "${name}"`);
      c.name = name;
    } else if (op.type === 'describe') c.description = String(op.description || '');
    else if (op.type === 'merge') {
      if (!codes.some((x) => x.id === op.intoId) || op.intoId === c.id) throw new Error('Invalid merge target');
      mergeMap[c.id] = op.intoId;
      codes.splice(codes.indexOf(c), 1);
    } else if (op.type === 'delete') codes.splice(codes.indexOf(c), 1);
    else throw new Error(`Unknown codebook operation ${op.type}`);
  }
  const codebook2 = { version: old.version + 1, codes, history: [...(old.history || []), { version: old.version, codes: old.codes, at: Date.now() }].slice(-20) };

  // reassigned_patterns_1
  const reassigned = reassignments.map(({ patternId, toCodeId }) => {
    const p = st.predictionPatterns.items.find((x) => x.id === patternId);
    if (!p) throw new Error(`Unknown pattern ${patternId}`);
    if (!codes.some((c) => c.id === toCodeId)) throw new Error('Unknown target code for pattern');
    return { ...p, fromCodeId: p.codeId, codeId: toCodeId };
  });

  const reviews = st.reviews.rows;
  const feats = features(st);
  const annotations2 = P.reassignAnnotations({ codebook: codebook2, annotations: st.annotations.items, mergeMap, reassigned, reviews, features: feats }); // tool_1 assign
  const ctx = { reviews, codes, annotations: annotations2, features: feats };
  const candidates = P.generateCandidates(ctx);                                      // tool_1 generate -> codebook_candidate_patterns_1
  const remap = (id) => { const seen = new Set(); while (mergeMap[id] && !seen.has(id)) { seen.add(id); id = mergeMap[id]; } return id; };
  const pinned = rescore(st.predictionPatterns.items.filter((p) => p.pinned).map((p) => {
    const r = reassigned.find((x) => x.id === p.id);
    return r ? { ...p, codeId: r.codeId } : { ...p, codeId: remap(p.codeId) };
  }).filter((p) => codes.some((c) => c.id === p.codeId)), ctx);
  const prediction = P.selectPredictionPatterns(candidates, { ...ctx, pinned });     // tool_1 select -> codebook_prediction_patterns_1
  const { weights, predictions } = await trainAndAssign({ reviews, codes, annotations: annotations2, patterns: prediction, feats }); // model_1 train/assign

  st.codebook = codebook2;
  st.annotations = { version: st.annotations.version + 1, items: annotations2 };
  st.candidatePatterns = { version: st.candidatePatterns.version + 1, items: candidates };
  st.predictionPatterns = { version: st.predictionPatterns.version + 1, items: prediction };
  st.linearWeights = weights;
  st.codePredictions = predictions;                                                 // revised_code_predictions_1
  st.matchedSpans = P.matchSpans(prediction, reviews, feats);
  st.curated = null;
  st.lastRun = { process: 7, at: Date.now(), provider: weights.provider, warning: weights.warning || null, reassignedPatterns: reassigned.length };
  store.save();
  return st.lastRun;
}

// ---------------------------------------------------------------------------
// Process 8: human specify semantic_group_mode -> model_2 translate -> tool_3 assign
// ---------------------------------------------------------------------------
const embeddingCache = new Map();
async function semanticGrouping({ mode }) {
  const st = store.get();
  const key = `${mode}|${st.reviews.rows.map((r) => r.id + r.text.length).join(',')}`;
  let emb = embeddingCache.get(key);
  if (!emb) { emb = await M.model2Translate({ reviews: st.reviews.rows, mode }); embeddingCache.set(key, emb); } // model_2 translate
  const groups = C.semanticGroups({ embeddings: emb.embeddings, axes: emb.axes });                              // tool_3 assign
  return { mode, axes: emb.axes, embeddings: emb.embeddings, groups };
}

// ---------------------------------------------------------------------------
// Process 9: human specify prediction_group_mode -> model_3 assign
// ---------------------------------------------------------------------------
async function predictionGrouping({ mode }) {
  const st = store.get();
  return M.model3Assign({ reviews: st.reviews.rows, annotations: st.annotations.items, mode });
}

// ---------------------------------------------------------------------------
// Process 10: human specify pattern_group_mode -> tool_2 match -> tool_3 assign
// ---------------------------------------------------------------------------
function patternGrouping({ mode }) {
  const st = store.get();
  const feats = features(st);
  const matches = P.patternMatches(st.candidatePatterns.items, st.reviews.rows, feats);  // tool_2 match
  const groups = C.groupByPatterns({ matches, patterns: st.candidatePatterns.items, codes: st.codebook.codes, mode }); // tool_3 assign
  return { mode, groups };
}

// ---------------------------------------------------------------------------
// Process 11: human specify ranking_strategy -> tool_3 rank
// ---------------------------------------------------------------------------
function rank({ strategy }) {
  const st = store.get();
  return { strategy, rankedReviews: C.rankReviews({ reviews: st.reviews.rows, predictions: st.codePredictions, annotations: st.annotations.items, strategy }) };
}

module.exports = {
  addCode, assignAnnotation, removeAnnotation, runPatternModel, decidePrediction, runCurated, patternsFromSpan,
  previewPattern, modifyPredictionPattern, exploreCandidate, reviseCodebook, semanticGrouping, predictionGrouping,
  patternGrouping, rank, trainAndAssign, snapToWords,
};
