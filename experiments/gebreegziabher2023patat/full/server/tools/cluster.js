// tool_3 — data clustering and ranking algorithms.
import { extractFeatures, STOPWORDS } from './nlp.js';

function cosine(a, b) {
  let s = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return s / (Math.sqrt(na * nb) || 1);
}

/**
 * tool_3 assign (process 8): agglomerative clustering, average linkage on cosine distance,
 * merged until `k` clusters remain.
 * @param {number[][]} vectors
 * @returns {number[][]} clusters as lists of row indices
 */
export function agglomerative(vectors, k) {
  const n = vectors.length;
  let clusters = vectors.map((_, i) => [i]);
  const D = vectors.map((a) => vectors.map((b) => 1 - cosine(a, b)));
  // cluster-distance cache keyed by cluster objects
  const dist = (A, B) => {
    let s = 0;
    for (const i of A) for (const j of B) s += D[i][j];
    return s / (A.length * B.length);
  };
  const target = Math.max(1, Math.min(k, n));
  while (clusters.length > target) {
    let best = Infinity, bi = 0, bj = 1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const d = dist(clusters[i], clusters[j]);
        if (d < best) { best = d; bi = i; bj = j; }
      }
    clusters[bi] = clusters[bi].concat(clusters[bj]);
    clusters.splice(bj, 1);
  }
  return clusters.sort((a, b) => b.length - a.length);
}

/** Short label for a group: its most frequent content lemmas. */
export function keywordLabel(texts, n = 3) {
  const counts = new Map();
  for (const t of texts) {
    const seen = new Set();
    for (const tok of extractFeatures(t)) {
      if (STOPWORDS.has(tok.lemma) || !/^[a-z]{3,}$/.test(tok.lemma) || seen.has(tok.lemma)) continue;
      seen.add(tok.lemma);
      counts.set(tok.lemma, (counts.get(tok.lemma) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w).join(' · ') || 'misc';
}

/**
 * tool_3 assign (process 10): group items by the exact set of patterns they satisfy.
 * @param {{reviewId:string, keys:string[]}[]} patternMatches
 */
export function groupBySignature(patternMatches) {
  const groups = new Map();
  for (const m of patternMatches) {
    const sig = [...m.keys].sort().join(' ∧ ') || '';
    if (!groups.has(sig)) groups.set(sig, []);
    groups.get(sig).push(m.reviewId);
  }
  return [...groups.entries()]
    .map(([sig, reviewIds]) => ({ id: sig || 'none', label: sig || 'No pattern matched', patterns: sig ? sig.split(' ∧ ') : [], reviewIds }))
    .sort((a, b) => (a.id === 'none') - (b.id === 'none') || b.reviewIds.length - a.reviewIds.length);
}

/**
 * tool_3 rank (process 11).
 * @param {'positive'|'negative'|'uncertain'} strategy
 * @param {Map<string, number>} probs reviewId -> P(code)
 */
export function rankReviews(reviewIds, probs, strategy) {
  const p = (id) => probs.get(id) ?? 0;
  const key = {
    positive: (id) => -p(id),
    negative: (id) => p(id),
    uncertain: (id) => Math.abs(p(id) - 0.5),
  }[strategy];
  return [...reviewIds].sort((a, b) => key(a) - key(b));
}
