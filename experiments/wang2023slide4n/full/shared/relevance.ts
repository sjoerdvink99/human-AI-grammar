import type { CellRelevance } from './types';

/** Relevance of every cell to a set of focus cells: max edge weight in either direction, normalized to 0..1. */
export function relevanceTo(rel: CellRelevance, focus: string[]): Record<string, number> {
  const scores: Record<string, number> = {};
  const max = Math.max(1, ...rel.edges.map((e) => e.weight));
  for (const e of rel.edges) {
    if (focus.includes(e.source)) scores[e.target] = Math.max(scores[e.target] ?? 0, e.weight / max);
    if (focus.includes(e.target)) scores[e.source] = Math.max(scores[e.source] ?? 0, e.weight / max);
  }
  return scores;
}
