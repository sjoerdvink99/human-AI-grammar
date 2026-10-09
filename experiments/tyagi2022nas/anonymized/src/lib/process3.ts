/** Process 3: landscape of graphs around the user's graph. */
import { Graph, cloneGraph, graphKey, shd, wouldCreateCycle } from './graph';
import { Rng, randInt } from './random';
import { classicalMDS } from './stats';

/**
 * [tool generate] r3_2 → r14: graphs reached from the user graph by random walks of 1..maxEdits
 * single-edge edits (add, remove, reverse), keeping acyclicity. r3_2 itself is item 0.
 */
export function generateLandscapeGraphs(user: Graph, count: number, rng: Rng, maxEdits = 6): Graph[] {
  const n = user.nodes.length;
  const out: Graph[] = [user];
  const seen = new Set([graphKey(user)]);
  let attempts = 0;
  while (out.length < count && attempts < count * 20) {
    attempts++;
    const g = cloneGraph(user);
    const k = 1 + randInt(rng, maxEdits);
    for (let e = 0; e < k; e++) {
      const i = randInt(rng, n);
      let j = randInt(rng, n - 1);
      if (j >= i) j++;
      if (g.adj[i][j]) {
        g.adj[i][j] = 0;
        if (rng() < 0.5 && !wouldCreateCycle(g.adj, j, i)) g.adj[j][i] = 1; // reverse
      } else if (!g.adj[j][i] && !wouldCreateCycle(g.adj, i, j)) g.adj[i][j] = 1; // add
    }
    const key = graphKey(g);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(g);
    }
  }
  return out;
}

/** r15: graphs matched onto a shared edge vocabulary. */
export interface MatchTable {
  /** column labels: "A→B" */
  columns: string[];
  pairs: [number, number][];
  /** one row per graph, 0/1 per column */
  rows: number[][];
  /** structural Hamming distance of each graph to the reference graph */
  shd: number[];
}

/** [tool match] r14 (+ r3_2) → r15 */
export function matchGraphs(graphs: Graph[], reference: Graph): MatchTable {
  const n = reference.nodes.length;
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (i !== j && graphs.some((g) => g.adj[i][j])) pairs.push([i, j]);
  return {
    columns: pairs.map(([i, j]) => `${reference.nodes[i]}→${reference.nodes[j]}`),
    pairs,
    rows: graphs.map((g) => pairs.map(([i, j]) => g.adj[i][j])),
    shd: graphs.map((g) => shd(g, reference)),
  };
}

/** [tool translate] r15 → r16: 2-D positions by classical MDS on Hamming distance between rows. */
export function projectMDS(table: MatchTable): [number, number][] {
  const D = table.rows.map((a) => table.rows.map((b) => a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0)));
  return classicalMDS(D);
}
