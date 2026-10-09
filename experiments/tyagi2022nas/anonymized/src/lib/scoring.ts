/** r8 and r9 evaluations of graphs. */
import { Graph, parentsOf, shd } from './graph';
import { ols, standardizedColumns } from './stats';

/**
 * Linear-Gaussian BIC scorer with a local-score cache. Score is −BIC / N, so higher is better.
 * Used for r5 (training evaluation) and r8 (data fit of each population member).
 */
export class Scorer {
  readonly cols: number[][];
  readonly N: number;
  private cache = new Map<string, number>();

  constructor(rows: number[][]) {
    this.cols = standardizedColumns(rows);
    this.N = rows.length;
  }

  local(j: number, parents: number[]): number {
    const key = `${j}|${parents.join(',')}`;
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    const { rss } = ols(parents.map((p) => this.cols[p]), this.cols[j]);
    const sigma2 = Math.max(rss / this.N, 1e-9);
    const bic = this.N * Math.log(sigma2) + (parents.length + 1) * Math.log(this.N);
    const s = -bic / this.N;
    this.cache.set(key, s);
    return s;
  }

  score(g: Graph): number {
    let s = 0;
    for (let j = 0; j < g.nodes.length; j++) s += this.local(j, parentsOf(g, j));
    return s;
  }
}

/** r9: agreement of a graph with the user's graph r3_2, 1 − SHD / number of node pairs. */
export function agreementScore(g: Graph, user: Graph): number {
  const n = g.nodes.length;
  const pairs = (n * (n - 1)) / 2 || 1;
  return 1 - shd(g, user) / pairs;
}
