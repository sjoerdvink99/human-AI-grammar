// tool_2: the vector index r8 (compose) and nearest-neighbour matching (match).
import type { IndexEntry, SearchMatch } from "./types.js";

/** P2 tool_2 compose: r7* + r5* → r8 */
export function upsert(index: IndexEntry[], id: number, vector: number[]): IndexEntry[] {
  return [...index.filter((e) => e.id !== id), { id, vector }];
}

function cosine(a: number[], b: number[]) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na * nb) || 1);
}

/** P7 tool_2 match: r27 + r8 → r28* (all videos, ranked by similarity) */
export function match(index: IndexEntry[], query: number[]): SearchMatch[] {
  return index
    .map((e) => ({ id: e.id, score: Math.round(cosine(e.vector, query) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score);
}
