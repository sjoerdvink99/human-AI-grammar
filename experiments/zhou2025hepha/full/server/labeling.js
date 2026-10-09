// Deterministic tool steps: [tool assign], [tool evaluate], [tool select].
import { covers, compileFacts, confidence, vocabulary, norm, formatLiteral } from './rules.js';
import { clauseStats } from './foil.js';

/** Recompute clause stats on the manual labels (needed after a human edits rules). */
export function restat(rules, examples) {
  return rules.map((r) => ({
    ...r,
    stats: clauseStats(r.body, examples.filter((e) => e.label === r.head), examples.filter((e) => e.label !== r.head)),
  }));
}

/** Label one image: the firing clause with highest confidence wins; ties go to rule order. */
export function classify(rules, facts) {
  let best = null;
  const firing = new Set();
  for (const r of rules) {
    if (!r.body.length || !covers(r.body, facts)) continue;
    firing.add(r.head);
    const conf = confidence(r.stats);
    if (!best || conf > best.confidence) best = { label: r.head, confidence: conf, ruleId: r.id };
  }
  return { label: best?.label ?? null, confidence: best?.confidence ?? 0, ruleId: best?.ruleId ?? null, firing: [...firing] };
}

/** [tool assign]: rules × visual_features → auto_labels */
export function applyRules(rules, featuresById) {
  const out = {};
  for (const [id, f] of Object.entries(featuresById)) out[id] = classify(rules, compileFacts(f));
  return out;
}

/** [tool evaluate]: per-class accuracy of the rules on the holdout set → rule_accuracy */
export function evaluateAccuracy(rules, holdoutFeatures, holdoutLabels, classes) {
  const perClass = {};
  for (const c of classes.map(norm)) perClass[c] = { support: 0, correct: 0, predicted: 0, recall: 0, precision: 0 };
  let n = 0, correct = 0, covered = 0;
  const predictions = {};
  for (const [id, truth] of Object.entries(holdoutLabels)) {
    const f = holdoutFeatures[id];
    if (!f) continue;
    const t = norm(truth);
    const pred = classify(rules, compileFacts(f));
    predictions[id] = pred;
    n++;
    if (pred.label) covered++;
    if (perClass[t]) perClass[t].support++;
    if (pred.label && perClass[pred.label]) perClass[pred.label].predicted++;
    if (pred.label === t) { correct++; if (perClass[t]) perClass[t].correct++; }
  }
  for (const s of Object.values(perClass)) {
    s.recall = s.support ? s.correct / s.support : 0;
    s.precision = s.predicted ? s.correct / s.predicted : 0;
  }
  return { perClass, overall: { n, accuracy: n ? correct / n : 0, coverage: n ? covered / n : 0 }, predictions };
}

/** [tool select]: informative, diverse unlabeled images → recommended_images */
export function recommendImages(featuresById, autoLabels, manualLabels, k = 6) {
  const items = [];
  for (const [id, f] of Object.entries(featuresById)) {
    if (manualLabels[id]) continue;
    const a = autoLabels[id] ?? { label: null, firing: [], confidence: 0 };
    let score, reason;
    if (a.firing.length > 1) { score = 1; reason = `conflict: ${a.firing.join(' vs ')}`; }
    else if (!a.label) { score = 0.9; reason = 'no rule fires'; }
    else { score = 1 - a.confidence; reason = `low confidence (${Math.round(a.confidence * 100)}%) ${a.label}`; }
    items.push({ imageId: id, score, reason, feats: featureSet(f) });
  }
  const labeled = Object.keys(manualLabels).filter((id) => featuresById[id]).map((id) => featureSet(featuresById[id]));
  const chosen = [];
  while (chosen.length < k && items.length) {
    let bestI = -1, bestV = -Infinity;
    items.forEach((it, i) => {
      const refs = [...labeled, ...chosen.map((c) => c.feats)];
      const div = refs.length ? Math.min(...refs.map((r) => jaccardDistance(it.feats, r))) : 1;
      const v = it.score * (0.4 + 0.6 * div);
      if (v > bestV) { bestV = v; bestI = i; }
    });
    const [it] = items.splice(bestI, 1);
    chosen.push(it);
  }
  return chosen.map(({ imageId, score, reason }) => ({ imageId, score: +score.toFixed(3), reason }));
}

function featureSet(f) {
  const s = new Set();
  const types = new Map((f.objects ?? []).map((o) => [o.id, norm(o.type)]));
  for (const o of f.objects ?? []) { s.add(norm(o.type)); for (const a of o.attributes ?? []) s.add(`${norm(a)}:${norm(o.type)}`); }
  for (const r of f.relations ?? []) s.add(`${types.get(r.subject)}-${norm(r.predicate)}-${types.get(r.object)}`);
  for (const x of f.scene ?? []) s.add(`scene:${norm(x)}`);
  return s;
}

function jaccardDistance(a, b) {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return 1 - inter / (a.size + b.size - inter);
}

/**
 * [tool evaluate] (process 4): saliency of predicates within rules → predicate_importance
 *  - literals: for each clause literal, F1(clause) − F1(clause without the literal) on all labeled data
 *  - palette: per class, single predicates ranked by information gain (class vs rest)
 */
export function predicateImportance(rules, labeled, cfg) {
  const f1 = (body, cls) => {
    let tp = 0, fp = 0, fn = 0;
    for (const e of labeled) {
      const hit = body.length > 0 && covers(body, e.facts);
      if (hit && e.label === cls) tp++;
      else if (hit) fp++;
      else if (e.label === cls) fn++;
    }
    return tp ? (2 * tp) / (2 * tp + fp + fn) : 0;
  };
  const literals = {};
  for (const r of rules) {
    const base = f1(r.body, r.head);
    literals[r.id] = r.body.map((_, i) => {
      const without = r.body.filter((__, j) => j !== i);
      return +(base - f1(without, r.head)).toFixed(3);
    });
  }
  const { arity, kind } = vocabulary(cfg);
  const palette = {};
  for (const cls of (cfg.classes ?? []).map(norm)) {
    const scored = [];
    for (const [pred, ar] of arity) {
      const lit = ar === 0 ? { pred, args: [], neg: false } : ar === 1 ? { pred, args: ['X'], neg: false } : { pred, args: ['X', 'Y'], neg: false };
      const gain = infoGain(labeled, (e) => covers([lit], e.facts), cls);
      const inClass = labeled.filter((e) => e.label === cls);
      const freq = inClass.length ? inClass.filter((e) => covers([lit], e.facts)).length / inClass.length : 0;
      scored.push({ pred, kind: kind.get(pred), literal: formatLiteral(lit), gain: +gain.toFixed(3), freqInClass: +freq.toFixed(2) });
    }
    palette[cls] = scored.sort((a, b) => b.gain - a.gain);
  }
  return { literals, palette };
}

function infoGain(examples, test, cls) {
  const H = (xs) => {
    if (!xs.length) return 0;
    const p = xs.filter((e) => e.label === cls).length / xs.length;
    return p === 0 || p === 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
  };
  const yes = examples.filter(test), no = examples.filter((e) => !test(e));
  if (!examples.length) return 0;
  return H(examples) - (yes.length / examples.length) * H(yes) - (no.length / examples.length) * H(no);
}
