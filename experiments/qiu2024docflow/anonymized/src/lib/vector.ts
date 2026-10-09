import type { Doc, ScoredDoc, SearchConfig } from "./types";

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Center vectors on a reference mean so cosine reflects differences between documents rather than shared baseline. */
export function center(vs: number[][], mean: number[]): number[][] {
  return vs.map((v) => v.map((x, i) => x - mean[i]));
}
export function mean(vs: number[][]): number[] {
  const d = vs[0]?.length ?? 0;
  const m = new Array(d).fill(0);
  vs.forEach((v) => v.forEach((x, i) => (m[i] += x / vs.length)));
  return m;
}

/** tool_2 match: query vector + doc vectors + config -> matched docs (r9) with scores (r10). */
export function matchByCosine(query: number[], docs: Doc[], vectors: number[][], cfg: SearchConfig): ScoredDoc[] {
  const m = mean(vectors);
  const q = query.map((x, i) => x - m[i]);
  const cv = center(vectors, m);
  return docs
    .map((d, i) => ({ ...d, score: cosine(q, cv[i]) }))
    .filter((d) => d.score >= cfg.minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, cfg.topK));
}
