// tool_2 match (processes 9, 10): nearest styles to a query vector by cosine similarity.
import type { StyleLibrary, StyleMatch } from '../../shared/types.ts';

export function cosine(a: number[], b: number[]): number {
  // centre on 0.5 so that "neutral" scores don't dominate similarity
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - 0.5, y = b[i] - 0.5;
    dot += x * y; na += x * x; nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function matchStyles(lib: StyleLibrary, query: number[], k = 6): StyleMatch[] {
  return lib.styles
    .map((s, i) => ({ ...s, vector: lib.vectors[i], score: cosine(query, lib.vectors[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
