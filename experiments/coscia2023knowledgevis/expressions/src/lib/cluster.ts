// Process 1, [tool_2 assign]: (predictions_1) -> (cluster_assignments_1: label tabular)
// Average-linkage agglomerative clustering of prompts by the similarity of their predicted words.
import type { AnalysisSettings, ClusterAssignment, PredictionRow } from "../types";

export type Vectors = Map<string, Map<string, number>>; // promptId -> word -> probability

export function promptVectors(rows: PredictionRow[], promptOrder?: string[]): Vectors {
  const v: Vectors = new Map();
  for (const id of promptOrder ?? []) v.set(id, new Map());
  for (const r of rows) {
    if (!v.has(r.promptId)) v.set(r.promptId, new Map());
    v.get(r.promptId)!.set(r.word, r.probability);
  }
  return v;
}

export function similarity(a: Map<string, number>, b: Map<string, number>, kind: AnalysisSettings["similarity"]): number {
  if (kind === "jaccard") {
    let inter = 0;
    for (const w of a.keys()) if (b.has(w)) inter++;
    const union = a.size + b.size - inter;
    return union === 0 ? 0 : inter / union;
  }
  let dot = 0,
    na = 0,
    nb = 0;
  for (const [w, p] of a) {
    na += p * p;
    const q = b.get(w);
    if (q !== undefined) dot += p * q;
  }
  for (const q of b.values()) nb += q * q;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export function similarityMatrix(ids: string[], vecs: Vectors, kind: AnalysisSettings["similarity"]): number[][] {
  return ids.map((a) => ids.map((b) => (a === b ? 1 : similarity(vecs.get(a)!, vecs.get(b)!, kind))));
}

export function clusterPrompts(
  rows: PredictionRow[],
  promptIds: string[],
  settings: Pick<AnalysisSettings, "numClusters" | "similarity">,
): ClusterAssignment[] {
  const ids = promptIds.length ? promptIds : [...new Set(rows.map((r) => r.promptId))];
  const vecs = promptVectors(rows, ids);
  const sim = similarityMatrix(ids, vecs, settings.similarity);
  let groups: number[][] = ids.map((_, i) => [i]);
  const k = Math.max(1, Math.min(settings.numClusters, ids.length));
  const avg = (g: number[], h: number[]) => {
    let s = 0;
    for (const i of g) for (const j of h) s += sim[i][j];
    return s / (g.length * h.length);
  };
  while (groups.length > k) {
    let best = -Infinity,
      bi = 0,
      bj = 1;
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const s = avg(groups[i], groups[j]);
        if (s > best) [best, bi, bj] = [s, i, j];
      }
    groups[bi] = [...groups[bi], ...groups[bj]];
    groups.splice(bj, 1);
  }
  // Number clusters by the order of their first prompt so labels are stable.
  groups = groups.map((g) => g.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
  const out: ClusterAssignment[] = [];
  groups.forEach((g, c) => g.forEach((i) => out.push({ promptId: ids[i], cluster: c })));
  return out.sort((a, b) => ids.indexOf(a.promptId) - ids.indexOf(b.promptId));
}
