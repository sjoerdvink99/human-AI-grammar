// tool_3 — weighted-average ensemble.
import { DIMENSIONS } from './kinematics.mjs';

export const ML_WEIGHT = 0.5;
export const RATING_LABELS = { 0: 'Impaired', 1: 'Mildly impaired', 2: 'Normal' };

/** tool_3 compose: hybrid_scores = w·ml + (1−w)·rule per dimension (ml only when a dimension has no rules). */
export function composeHybrid(mlScores, ruleScores, w = ML_WEIGHT) {
  const out = {};
  for (const d of DIMENSIONS) {
    const ml = mlScores[d];
    const rule = ruleScores[d];
    out[d] = Number((rule === null || rule === undefined ? ml : w * ml + (1 - w) * rule).toFixed(3));
  }
  return out;
}

/** tool_3 assign: quality_predictions — a 0/1/2 rating per dimension from the hybrid score. */
export function assignPredictions(hybridScores) {
  const out = {};
  for (const d of DIMENSIONS) {
    const s = hybridScores[d];
    const rating = s >= 2 / 3 ? 2 : s >= 1 / 3 ? 1 : 0;
    out[d] = { rating, label: RATING_LABELS[rating], score: s };
  }
  return out;
}
