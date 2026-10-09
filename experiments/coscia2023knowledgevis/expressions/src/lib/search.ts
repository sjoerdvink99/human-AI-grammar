// Process 5, [tool_1 match]: (predictions_1) + (search_term_1) -> (matches_1: selection tabular)
import type { PredictionRow } from "../types";

export interface Matches {
  rows: PredictionRow[];
  words: Set<string>;
  promptIds: Set<string>;
}

export const NO_MATCHES: Matches = { rows: [], words: new Set(), promptIds: new Set() };

export function matchWords(rows: PredictionRow[], term: string): Matches {
  const t = term.trim().toLowerCase();
  if (!t) return NO_MATCHES;
  const hit = rows.filter((r) => r.word.includes(t));
  return { rows: hit, words: new Set(hit.map((r) => r.word)), promptIds: new Set(hit.map((r) => r.promptId)) };
}
