// tool_2 = asymmetric semantic search (processes 9, 10, match step).
import type { StyleMatch, StyleRecord } from "../shared/types.ts";

export function mean(vectors: number[][]): number[] {
  const m = new Array(vectors[0]?.length ?? 0).fill(0);
  for (const v of vectors) v.forEach((x, i) => (m[i] += x / vectors.length));
  return m;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Rank styles by cosine similarity of mean-centred vectors. */
export function matchStyles(
  queryEmbedding: number[],
  kb: StyleRecord[],
  embeddings: number[][],
  k = 10,
): StyleMatch[] {
  const mu = mean(embeddings);
  const q = queryEmbedding.map((x, i) => x - mu[i]);
  return kb
    .map((s, i) => ({ ...s, score: cosine(q, embeddings[i].map((x, j) => x - mu[j])) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
