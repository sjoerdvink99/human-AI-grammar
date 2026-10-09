// tool_1 translate: judgments -> score table; tool_1 assign: scores -> matches (threshold).
import type { Judgment, Matches, Scores } from './types.ts';

export const ANSWER_SCORE: Record<Judgment['answer'], number> = { A: 1, B: 0.75, C: 0.5, D: 0.25, E: 0 };

export function judgmentsToScores(judgments: Judgment[]): Scores {
  const scores: Scores = {};
  for (const j of judgments) (scores[j.conceptId] ??= {})[j.docId] = ANSWER_SCORE[j.answer];
  return scores;
}

export function assignMatches(scores: Scores, threshold: number): Matches {
  const matches: Matches = {};
  for (const [cid, row] of Object.entries(scores)) {
    matches[cid] = {};
    for (const [did, s] of Object.entries(row)) matches[cid][did] = s >= threshold ? 1 : 0;
  }
  return matches;
}
