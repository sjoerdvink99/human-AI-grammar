// tool_1 — symbolic program synthesis and rule selection engine.
//   generate: enumerate interpretable patterns from positive examples and score them
//             against the annotations (candidate_patterns)
//   select:   choose up to five patterns per code (prediction_patterns)
import { extractFeatures, STOPWORDS } from './nlp.js';
import { matchTokens, patternKey, parsePattern, makeMatchContext } from './match.js';

export const MAX_PER_CODE = 5;
export const MAX_CANDIDATES = 30;
const UNLABELLED_FP_WEIGHT = 0.3;
const CONTENT_POS = new Set(['NOUN', 'VERB', 'ADJ', 'ADV', 'PROPN', 'NUM']);

/**
 * Positive and negative example sets for a code, from annotations.
 * Negatives: explicit negative labels, plus items labelled with another code but not this one.
 */
export function examplesFor(codeId, annotations) {
  const pos = new Set();
  const neg = new Set();
  const otherPos = new Set();
  for (const a of annotations) {
    if (a.codeId === codeId) (a.label > 0 ? pos : neg).add(a.reviewId);
    else if (a.label > 0) otherPos.add(a.reviewId);
  }
  for (const r of otherPos) if (!pos.has(r)) neg.add(r);
  for (const r of pos) neg.delete(r);
  return { pos, neg };
}

/** Abstractions a single token can be generalised to. */
function abstractions(tok) {
  const out = [];
  const isStop = STOPWORDS.has(tok.lemma) || STOPWORDS.has(tok.lower);
  out.push({ t: 'lemma', v: tok.lemma });
  if (tok.lower !== tok.lemma) out.push({ t: 'word', v: tok.lower });
  if (!isStop && CONTENT_POS.has(tok.pos) && /^[a-z]+$/.test(tok.lemma)) out.push({ t: 'soft', v: tok.lemma });
  out.push({ t: 'pos', v: tok.pos });
  if (tok.ent) out.push({ t: 'ent', v: tok.ent });
  return out;
}

const isAbstract = (e) => e.t === 'pos' || e.t === 'ent' || e.t === 'wild';
const isStopEl = (e) => (e.t === 'lemma' || e.t === 'word') && STOPWORDS.has(e.v);
/** A pattern must contain at least one concrete, non-stopword element (or an entity). */
function informative(els) {
  return els.some((e) => (e.t === 'soft' || ((e.t === 'lemma' || e.t === 'word') && !STOPWORDS.has(e.v)) || e.t === 'ent'));
}

function cartesian(lists) {
  return lists.reduce((acc, l) => acc.flatMap((a) => l.map((x) => [...a, x])), [[]]);
}

/** Enumerate candidate element sequences from a token window list. */
function enumerateFrom(tokens, lo, hi, add) {
  for (let i = lo; i < hi; i++) {
    // length 1
    for (const a of abstractions(tokens[i])) add([a]);
    // contiguous length 2 and 3
    for (let len = 2; len <= 3 && i + len <= hi; len++) {
      const lists = tokens.slice(i, i + len).map(abstractions);
      for (const els of cartesian(lists)) add(els);
    }
    // gapped pairs: A * B
    for (let j = i + 2; j <= Math.min(hi - 1, i + 4); j++) {
      for (const a of abstractions(tokens[i])) for (const b of abstractions(tokens[j])) add([a, { t: 'wild', v: '*' }, b]);
    }
  }
}

/**
 * tool_1 generate: synthesize candidate patterns for one code.
 * @param {object} args
 * @param {string} args.codeId
 * @param {{id:string,text:string}[]} args.reviews
 * @param {any[]} args.annotations
 * @param {Record<string,string[]>} args.softMatch
 * @param {any[]} args.spanConstraints  evidence spans (process 4)
 * @returns {any[]} candidate patterns sorted by score
 */
export function synthesizeCandidates({ codeId, reviews, annotations, softMatch = {}, spanConstraints = [] }) {
  const { pos, neg } = examplesFor(codeId, annotations);
  if (pos.size === 0) return [];
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const ctx = makeMatchContext(softMatch);
  const posSpans = spanConstraints.filter((s) => s.codeId === codeId && s.polarity > 0);
  const negSpans = spanConstraints.filter((s) => s.codeId === codeId && s.polarity < 0);

  // 1. enumerate from positive examples (restricted to the evidence span when one exists)
  const support = new Map(); // key -> {elements, from:Set, evidence:boolean}
  for (const rid of pos) {
    const r = byId.get(rid);
    if (!r) continue;
    const tokens = extractFeatures(r.text);
    const spans = posSpans.filter((s) => s.reviewId === rid);
    const windows = spans.length
      ? spans.map((s) => {
          const idx = tokens.map((t, i) => (t.start < s.end && t.end > s.start ? i : -1)).filter((i) => i >= 0);
          return idx.length ? [idx[0], idx[idx.length - 1] + 1, true] : null;
        }).filter(Boolean)
      : [[0, tokens.length, false]];
    for (const [lo, hi, ev] of windows) {
      enumerateFrom(tokens, lo, hi, (els) => {
        if (!informative(els) || els.every(isStopEl)) return;
        const key = patternKey(els);
        let s = support.get(key);
        if (!s) { s = { elements: els, from: new Set(), evidence: false }; support.set(key, s); }
        s.from.add(rid);
        if (ev) s.evidence = true;
      });
    }
  }

  // 2. prune by support before the expensive scoring
  const minSupport = pos.size >= 4 ? 2 : 1;
  let pool = [...support.entries()].filter(([, s]) => s.from.size >= minSupport || s.evidence);
  pool.sort((a, b) => b[1].from.size - a[1].from.size);
  pool = pool.slice(0, reviews.length > 500 ? 800 : 2500);

  // 3. score each candidate against labelled examples; matches on unlabelled items count as
  //    weak false positives so that very general rules (e.g. [food]) are not preferred
  const labelledIds = new Set([...pos, ...neg]);
  const tokOf = new Map(reviews.map((r) => [r.id, extractFeatures(r.text)]));
  const scored = [];
  for (const [key, s] of pool) {
    let tp = 0, fp = 0, unl = 0;
    let violates = false;
    for (const r of reviews) {
      const toks = tokOf.get(r.id);
      const m = matchTokens(s.elements, toks, ctx);
      if (!m.length) continue;
      if (!labelledIds.has(r.id)) { unl++; continue; }
      if (pos.has(r.id)) tp++; else fp++;
      // negative evidence: a pattern that fires inside a span the user marked as "not this code" is excluded
      for (const ns of negSpans) {
        if (ns.reviewId !== r.id) continue;
        if (m.some(([a, b]) => toks[a].start < ns.end && toks[b].end > ns.start)) violates = true;
      }
    }
    if (violates || tp === 0) continue;
    const precision = tp / (tp + fp);
    if (precision < 0.5) continue;
    const recall = tp / pos.size;
    const estPrecision = tp / (tp + fp + UNLABELLED_FP_WEIGHT * unl);
    const f1 = (2 * precision * recall) / (precision + recall);
    const f1est = (2 * estPrecision * recall) / (estPrecision + recall);
    const abstractCount = s.elements.filter(isAbstract).length;
    const score = f1est - 0.01 * s.elements.length - 0.02 * abstractCount + (s.evidence ? 0.15 : 0);
    scored.push({ id: `${codeId}|${key}`, codeId, key, elements: s.elements, tp, fp, unlabelledMatches: unl, precision, recall, f1, score, evidence: s.evidence });
  }
  scored.sort((a, b) => b.score - a.score || b.tp - a.tp);
  const top = scored.slice(0, MAX_CANDIDATES);
  // rules derived from an evidence span are always offered (candidate_patterns_2)
  for (const c of scored.filter((x) => x.evidence).slice(0, 8)) if (!top.includes(c)) top.push(c);
  return top.sort((a, b) => b.score - a.score);
}

/**
 * tool_1 select: up to five patterns per code. Pinned patterns are always kept,
 * removed ones never chosen; the rest are added greedily by new positive coverage.
 */
export function selectPatterns({ codeId, candidates, reviews, annotations, softMatch = {}, curation = { pins: [], removed: [] } }) {
  const { pos } = examplesFor(codeId, annotations);
  const removed = new Set(curation.removed.filter((p) => p.codeId === codeId).map((p) => p.key));
  const pinnedKeys = curation.pins.filter((p) => p.codeId === codeId).map((p) => p.key);
  const ctx = makeMatchContext(softMatch);
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const covers = (els) => {
    const s = new Set();
    for (const rid of pos) {
      const r = byId.get(rid);
      if (r && matchTokens(els, extractFeatures(r.text), ctx).length) s.add(rid);
    }
    return s;
  };
  const chosen = [];
  const covered = new Set();
  for (const key of pinnedKeys) {
    const c = candidates.find((x) => x.key === key) || pinnedStub(codeId, key);
    chosen.push({ ...c, pinned: true });
    for (const r of covers(c.elements)) covered.add(r);
  }
  for (const c of candidates) {
    if (chosen.length >= Math.max(MAX_PER_CODE, pinnedKeys.length)) break;
    if (removed.has(c.key) || chosen.some((x) => x.key === c.key)) continue;
    const cov = covers(c.elements);
    const gain = [...cov].filter((r) => !covered.has(r)).length;
    if (gain === 0) continue;
    chosen.push({ ...c, pinned: false });
    for (const r of cov) covered.add(r);
  }
  return chosen;
}

function pinnedStub(codeId, key) {
  return { id: `${codeId}|${key}`, codeId, key, elements: parsePattern(key), tp: 0, fp: 0, precision: 0, recall: 0, f1: 0, score: 0 };
}
