// Orchestration of processes 2, 3 and 4: extract → generate → select → train → assign → match.
import { extractFeatures } from './tools/nlp.js';
import { synthesizeCandidates, selectPatterns, examplesFor } from './tools/synth.js';
import { matchTokens, makeMatchContext } from './tools/match.js';
import { trainLogistic, predictProb } from './models/linear.js';

export const RETRAIN_EVERY = 10;
export const RECOMMEND_THRESHOLD = 0.5;

/** tool_2 extract for the whole dataset (cached per text). */
export function extractAll(state) {
  for (const r of state.reviews) extractFeatures(r.text);
}

/** Binary match features of each review for a list of patterns. */
function featureMatrix(state, patterns, ctx) {
  const rows = new Map();
  for (const r of state.reviews) {
    const toks = extractFeatures(r.text);
    rows.set(r.id, patterns.map((p) => (matchTokens(p.elements, toks, ctx).length ? 1 : 0)));
  }
  return rows;
}

/**
 * model_1 train + model_1 assign for one code, given its prediction (or curated) pattern set.
 */
export function trainAndAssignCode(state, codeId, patterns) {
  const ctx = makeMatchContext(state.softMatch);
  const rows = featureMatrix(state, patterns, ctx);
  const { pos, neg } = examplesFor(codeId, state.annotations);
  const X = [], y = [], sw = [];
  for (const id of pos) if (rows.has(id)) { X.push(rows.get(id)); y.push(1); sw.push(1); }
  for (const id of neg) if (rows.has(id)) { X.push(rows.get(id)); y.push(0); sw.push(1); }
  if (neg.size === 0) {
    // no negatives yet: unlabelled items act as weak negatives
    for (const r of state.reviews) if (!pos.has(r.id)) { X.push(rows.get(r.id)); y.push(0); sw.push(0.2); }
  }
  const m = trainLogistic(X, y, sw);
  const w = {};
  patterns.forEach((p, j) => (w[p.key] = m.w[j]));
  state.model.weights[codeId] = { bias: m.bias, w };
  const probs = {};
  for (const r of state.reviews) probs[r.id] = patterns.length ? predictProb(m, rows.get(r.id)) : 0;
  state.model.probs[codeId] = probs;
  let correct = 0;
  X.forEach((x, i) => sw[i] === 1 && ((predictProb(m, x) >= 0.5 ? 1 : 0) === y[i]) && correct++);
  return { trainAccuracy: pos.size + neg.size ? correct / (pos.size + neg.size) : null, nPos: pos.size, nNeg: neg.size };
}

function pushHistory(state, trigger, perCode) {
  const m = state.model;
  m.round += 1;
  m.trainedAt = new Date().toISOString();
  m.trigger = trigger;
  m.history.push({ round: m.round, at: m.trainedAt, trigger, nAnnotations: state.annotations.length, perCode });
  if (m.history.length > 50) m.history.shift();
}

/**
 * Process 2 (and 7's re-synthesis): tool_2 extract → tool_1 generate → tool_1 select → model_1 train → model_1 assign.
 */
export function trainRound(state, trigger = 'manual', codeIds = null) {
  extractAll(state);
  const perCode = {};
  for (const code of state.codebook.codes) {
    if (codeIds && !codeIds.includes(code.id)) continue;
    const args = { codeId: code.id, reviews: state.reviews, annotations: state.annotations, softMatch: state.softMatch };
    const candidates = synthesizeCandidates({ ...args, spanConstraints: state.spanConstraints });
    const prediction = selectPatterns({ ...args, candidates, curation: state.curation });
    state.model.candidates[code.id] = candidates;
    state.model.prediction[code.id] = prediction;
    perCode[code.id] = { patterns: prediction.map((p) => p.key), ...trainAndAssignCode(state, code.id, prediction) };
  }
  state.sinceTrain = 0;
  state.lastEvidence = null;
  pushHistory(state, trigger, perCode);
}

/** Retrain after every RETRAIN_EVERY new annotations (process 2 trigger). */
export function maybeAutoTrain(state) {
  if (state.sinceTrain >= RETRAIN_EVERY) {
    trainRound(state, 'auto');
    return true;
  }
  return false;
}

/**
 * Process 3: the user pins or removes a pattern; the curated set retrains model_1 and re-assigns.
 * @param {'pin'|'unpin'|'remove'|'restore'} op
 */
export function curate(state, { codeId, key, op }) {
  const { pins, removed } = state.curation;
  const same = (p) => p.codeId === codeId && p.key === key;
  state.curation.pins = pins.filter((p) => !same(p));
  state.curation.removed = removed.filter((p) => !same(p));
  if (op === 'pin') state.curation.pins.push({ codeId, key });
  if (op === 'remove') state.curation.removed.push({ codeId, key });

  // curated_prediction_set: current prediction set, minus removed, plus pinned candidates
  const current = state.model.prediction[codeId] || [];
  const cands = state.model.candidates[codeId] || [];
  const removedKeys = new Set(state.curation.removed.filter((p) => p.codeId === codeId).map((p) => p.key));
  const pinnedKeys = new Set(state.curation.pins.filter((p) => p.codeId === codeId).map((p) => p.key));
  const curated = current.filter((p) => !removedKeys.has(p.key)).map((p) => ({ ...p, pinned: pinnedKeys.has(p.key) }));
  for (const k of pinnedKeys) {
    if (!curated.some((p) => p.key === k)) {
      const c = cands.find((p) => p.key === k);
      if (c) curated.push({ ...c, pinned: true });
    }
  }
  if (op === 'restore' && !curated.some((p) => p.key === key)) {
    const c = cands.find((p) => p.key === key);
    if (c) curated.push({ ...c, pinned: false });
  }
  state.model.prediction[codeId] = curated;
  const stats = trainAndAssignCode(state, codeId, curated);
  pushHistory(state, 'curation', { [codeId]: { patterns: curated.map((p) => p.key), ...stats } });
}

/**
 * Process 4: an evidence span constrains the rule search for a code → candidate_patterns_2.
 */
export function addEvidence(state, { reviewId, codeId, start, end, polarity }) {
  state.spanConstraints = state.spanConstraints.filter(
    (s) => !(s.reviewId === reviewId && s.codeId === codeId && s.start === start && s.end === end)
  );
  state.spanConstraints.push({ reviewId, codeId, start, end, polarity });
  const candidates = synthesizeCandidates({
    codeId,
    reviews: state.reviews,
    annotations: state.annotations,
    softMatch: state.softMatch,
    spanConstraints: state.spanConstraints,
  });
  state.model.candidates[codeId] = candidates;
  state.lastEvidence = { codeId, reviewId, polarity, start, end, keys: candidates.map((c) => c.key) };
  return candidates;
}

/** Per-review view: matched_spans of prediction patterns and code_predictions as recommendations. */
export function reviewView(state) {
  const ctx = makeMatchContext(state.softMatch);
  const annByReview = new Map();
  for (const a of state.annotations) {
    if (!annByReview.has(a.reviewId)) annByReview.set(a.reviewId, []);
    annByReview.get(a.reviewId).push(a);
  }
  return state.reviews.map((r) => {
    const toks = extractFeatures(r.text);
    const anns = annByReview.get(r.id) || [];
    const spans = [];
    const recommendations = [];
    for (const code of state.codebook.codes) {
      const pats = state.model.prediction[code.id] || [];
      const weights = state.model.weights[code.id]?.w || {};
      const matchedKeys = [];
      for (const p of pats) {
        const m = matchTokens(p.elements, toks, ctx);
        if (!m.length) continue;
        matchedKeys.push(p.key);
        for (const [a, b] of m) spans.push({ codeId: code.id, key: p.key, start: toks[a].start, end: toks[b].end });
      }
      const prob = state.model.probs[code.id]?.[r.id];
      const annotated = anns.some((a) => a.codeId === code.id);
      if (!annotated && prob >= RECOMMEND_THRESHOLD && matchedKeys.some((k) => (weights[k] ?? 0) > 0)) {
        recommendations.push({ codeId: code.id, prob, keys: matchedKeys });
      }
    }
    return {
      id: r.id,
      text: r.text,
      annotations: anns.map(({ codeId, label }) => ({ codeId, label })),
      evidence: state.spanConstraints.filter((s) => s.reviewId === r.id),
      recommendations,
      spans,
    };
  });
}
