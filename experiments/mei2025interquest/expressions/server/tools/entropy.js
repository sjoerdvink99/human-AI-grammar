// @ts-check
// tool_2 — information-theoretic question targeting.

/**
 * Shannon entropy in bits of a (re-normalised) probability distribution.
 * @param {number[]} probs
 */
export function entropy(probs) {
  const clean = probs.map((p) => (Number.isFinite(p) && p > 0 ? p : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  if (total === 0) return clean.length > 0 ? Math.log2(clean.length) : 0; // no information → uniform
  const h = -clean.reduce((acc, p) => (p > 0 ? acc + (p / total) * Math.log2(p / total) : acc), 0);
  return h === 0 ? 0 : h; // avoid -0
}

/**
 * Process 3 · [tool_2 evaluate]: question_candidates* → entropy_scores*
 * @param {{options: {probability: number}[]}[]} candidates
 */
export function scoreCandidates(candidates) {
  return candidates.map((c) => Number(entropy(c.options.map((o) => o.probability)).toFixed(4)));
}

/**
 * Process 3 · [tool_2 select]: question_candidates* + entropy_scores* → question_target
 * The most uncertain candidate (ties → earliest).
 * @template T @param {T[]} candidates @param {number[]} scores
 */
export function selectMaxEntropy(candidates, scores) {
  let best = 0;
  scores.forEach((s, i) => { if (s > scores[best]) best = i; });
  return { target: candidates[best], index: best, entropy: scores[best] };
}
