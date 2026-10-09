import type { AlignmentScore, Correspondence } from './types';

/** Hungarian algorithm (min-cost) on a rectangular matrix with rows <= cols. Returns col index per row. */
export function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  if (n === 0) return [];
  const m = cost[0].length;
  if (n > m) throw new Error('hungarian: rows must be <= cols');
  const INF = Number.POSITIVE_INFINITY;
  const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(INF);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j] > 0) result[p[j] - 1] = j - 1;
  return result;
}

/**
 * [tool assign]: (alignment_scores_1: tabular) -> (node_correspondences_1: tabular)
 * Per matching graph, a one-to-one query-node -> target-node assignment maximising total score.
 * Pairs whose score is 0 (not proposed by the model) are dropped.
 */
export function assignCorrespondences(
  scores: AlignmentScore[],
  queryNodes: number[],
  targetNodesByGraph: Map<string, number[]>,
): Correspondence[] {
  const out: Correspondence[] = [];
  for (const [graphId, targets] of targetNodesByGraph) {
    if (targets.length === 0 || queryNodes.length === 0) continue;
    const lookup = new Map<string, number>();
    for (const s of scores) if (s.graphId === graphId) lookup.set(`${s.queryNode}:${s.targetNode}`, s.score);
    // pad columns so rows <= cols (dummy targets with score 0)
    const cols = Math.max(targets.length, queryNodes.length);
    const cost = queryNodes.map((q) =>
      Array.from({ length: cols }, (_, j) => (j < targets.length ? -(lookup.get(`${q}:${targets[j]}`) ?? 0) : 0)),
    );
    const assign = hungarian(cost);
    assign.forEach((j, i) => {
      if (j < 0 || j >= targets.length) return;
      const score = lookup.get(`${queryNodes[i]}:${targets[j]}`) ?? 0;
      if (score > 0) out.push({ graphId, queryNode: queryNodes[i], targetNode: targets[j], score });
    });
  }
  return out;
}
