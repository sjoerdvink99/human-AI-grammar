/** Process 6: pick one graph from the population by a criterion and evaluate it. */
import { Graph, edgeCount, longestPath, maxInDegree } from './graph';
import { edgeFrequency } from './process5';

/** r25 */
export type Criterion = 'best_fit' | 'simplest_good' | 'most_typical';

export const criteria: { value: Criterion; label: string; help: string }[] = [
  { value: 'best_fit', label: 'Best fit', help: 'Highest data-fit score (r8).' },
  { value: 'simplest_good', label: 'Simplest good', help: 'Fewest edges among the top 20% by fit.' },
  { value: 'most_typical', label: 'Most typical', help: 'Closest to the population edge consensus.' },
];

/** [tool select] r7 + r8 + r25 → r26; returns the index into the population. */
export function pickGraph(graphs: Graph[], fit: number[], criterion: Criterion): number {
  const idx = graphs.map((_, i) => i);
  if (criterion === 'best_fit') return idx.reduce((b, i) => (fit[i] > fit[b] ? i : b), 0);
  if (criterion === 'simplest_good') {
    const top = [...idx].sort((a, b) => fit[b] - fit[a]).slice(0, Math.max(1, Math.ceil(graphs.length * 0.2)));
    return top.reduce((b, i) => {
      const d = edgeCount(graphs[i]) - edgeCount(graphs[b]);
      return d < 0 || (d === 0 && fit[i] > fit[b]) ? i : b;
    }, top[0]);
  }
  const f = edgeFrequency(graphs);
  const dist = (g: Graph) => g.adj.reduce((s, row, i) => s + row.reduce((t, v, j) => t + Math.abs(v - f[i][j]), 0), 0);
  return idx.reduce((b, i) => (dist(graphs[i]) < dist(graphs[b]) ? i : b), 0);
}

/** r27 */
export interface GraphEvaluation {
  edges: number;
  density: number;
  maxInDegree: number;
  longestPath: number;
}

/** [tool evaluate] r26 → r27: structural metrics of the chosen graph. */
export function evaluateGraph(g: Graph): GraphEvaluation {
  const n = g.nodes.length;
  const e = edgeCount(g);
  return { edges: e, density: n > 1 ? e / ((n * (n - 1)) / 2) : 0, maxInDegree: maxInDegree(g), longestPath: longestPath(g) };
}
