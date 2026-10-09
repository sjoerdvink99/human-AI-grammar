// [tool select] r9 + r10* -> r11: deterministic pick of the highest-scoring candidate.
// Ties go to the earliest candidate.
export function selectBest(candidates, scores) {
  if (!candidates.length || candidates.length !== scores.length) throw new Error('candidates/scores mismatch');
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  return { index: best, strategy: candidates[best] };
}
