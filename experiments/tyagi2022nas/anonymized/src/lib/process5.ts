/** Process 5: consensus edges from the population, applied to the user's graph. */
import { Graph, cloneGraph, wouldCreateCycle } from './graph';

/** [tool extract] r7 → r23: fraction of population graphs that contain each edge i → j. */
export function edgeFrequency(population: Graph[]): number[][] {
  const n = population[0]?.nodes.length ?? 0;
  const f = Array.from({ length: n }, () => Array(n).fill(0));
  population.forEach((g) => g.adj.forEach((row, i) => row.forEach((v, j) => (f[i][j] += v))));
  return f.map((r) => r.map((v) => v / Math.max(1, population.length)));
}

/**
 * [human modify] r3_2 + r24 → r3_3: for each selected cell i → j, adopt the population consensus:
 * add i → j (dropping j → i) when its frequency is at least 0.5, otherwise remove it.
 * Additions that would create a cycle are rejected and reported.
 */
export function applyConsensus(graph: Graph, freq: number[][], cells: [number, number][]) {
  const g = cloneGraph(graph);
  const rejected: [number, number][] = [];
  const sorted = [...cells].sort((a, b) => freq[b[0]][b[1]] - freq[a[0]][a[1]]);
  for (const [i, j] of sorted) {
    if (freq[i][j] >= 0.5) {
      if (g.adj[i][j]) continue;
      const hadReverse = g.adj[j][i];
      g.adj[j][i] = 0;
      if (wouldCreateCycle(g.adj, i, j)) {
        g.adj[j][i] = hadReverse;
        rejected.push([i, j]);
      } else g.adj[i][j] = 1;
    } else g.adj[i][j] = 0;
  }
  return { graph: g, rejected };
}
