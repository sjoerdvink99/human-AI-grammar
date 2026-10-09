import type { PredictionRow } from '../../shared/types';

/** [tool_1 match]: predictions_1 + search_term_1 -> matches_1 (case-insensitive; exact match preferred, else substring). */
export function matchPredictions(predictions: PredictionRow[], term: string): PredictionRow[] {
  const t = term.trim().toLowerCase();
  if (!t) return [];
  const exact = predictions.filter((r) => r.word.toLowerCase() === t);
  if (exact.length) return exact;
  return predictions.filter((r) => r.word.toLowerCase().includes(t));
}
