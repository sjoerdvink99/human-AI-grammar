/** Graph representation used for r3, r7, r13, r14, r22, r26: a DAG over dataset columns. */
export interface Graph {
  nodes: string[];
  /** adj[i][j] === 1 means an edge i → j */
  adj: number[][];
}

export type Edge = [number, number];

export function emptyGraph(nodes: string[]): Graph {
  return { nodes: [...nodes], adj: nodes.map(() => nodes.map(() => 0)) };
}

export function cloneGraph(g: Graph): Graph {
  return { nodes: g.nodes, adj: g.adj.map((r) => [...r]) };
}

export function edges(g: Graph): Edge[] {
  const out: Edge[] = [];
  g.adj.forEach((row, i) => row.forEach((v, j) => v && out.push([i, j])));
  return out;
}

export function edgeCount(g: Graph): number {
  return edges(g).length;
}

export function parentsOf(g: Graph, j: number): number[] {
  const p: number[] = [];
  for (let i = 0; i < g.nodes.length; i++) if (g.adj[i][j]) p.push(i);
  return p;
}

/** Is there a directed path from `from` to `to`? */
export function hasPath(adj: number[][], from: number, to: number): boolean {
  const seen = new Set<number>([from]);
  const stack = [from];
  while (stack.length) {
    const u = stack.pop()!;
    if (u === to) return true;
    adj[u].forEach((v, w) => {
      if (v && !seen.has(w)) {
        seen.add(w);
        stack.push(w);
      }
    });
  }
  return false;
}

/** Adding i → j creates a cycle iff j already reaches i. */
export function wouldCreateCycle(adj: number[][], i: number, j: number): boolean {
  return i === j || hasPath(adj, j, i);
}

export function isAcyclic(g: Graph): boolean {
  const n = g.nodes.length;
  const indeg = Array(n).fill(0);
  edges(g).forEach(([, j]) => indeg[j]++);
  const q = indeg.map((d, i) => (d === 0 ? i : -1)).filter((i) => i >= 0);
  let seen = 0;
  while (q.length) {
    const u = q.pop()!;
    seen++;
    g.adj[u].forEach((v, w) => {
      if (v && --indeg[w] === 0) q.push(w);
    });
  }
  return seen === n;
}

/** Structural Hamming distance: missing/extra edges count 1, reversed edges count 1. */
export function shd(a: Graph, b: Graph): number {
  const n = a.nodes.length;
  let d = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const ea = a.adj[i][j] ? 1 : a.adj[j][i] ? -1 : 0;
      const eb = b.adj[i][j] ? 1 : b.adj[j][i] ? -1 : 0;
      if (ea !== eb) d++;
    }
  return d;
}

export function graphKey(g: Graph): string {
  return g.adj.map((r) => r.join('')).join('|');
}

export function maxInDegree(g: Graph): number {
  return Math.max(0, ...g.nodes.map((_, j) => parentsOf(g, j).length));
}

/** Number of edges on the longest directed path (graph must be acyclic). */
export function longestPath(g: Graph): number {
  const n = g.nodes.length;
  const memo = new Map<number, number>();
  const visit = (u: number): number => {
    if (memo.has(u)) return memo.get(u)!;
    let best = 0;
    for (let v = 0; v < n; v++) if (g.adj[u][v]) best = Math.max(best, 1 + visit(v));
    memo.set(u, best);
    return best;
  };
  return Math.max(0, ...g.nodes.map((_, i) => visit(i)));
}

/** Toggle i → j as a user edit; returns null if it would create a cycle. Removes j → i when adding. */
export function toggleEdge(g: Graph, i: number, j: number): Graph | null {
  if (i === j) return null;
  const h = cloneGraph(g);
  if (h.adj[i][j]) {
    h.adj[i][j] = 0;
    return h;
  }
  h.adj[j][i] = 0;
  if (wouldCreateCycle(h.adj, i, j)) return null;
  h.adj[i][j] = 1;
  return h;
}

export function reverseEdge(g: Graph, i: number, j: number): Graph | null {
  if (!g.adj[i][j]) return null;
  const h = cloneGraph(g);
  h.adj[i][j] = 0;
  if (wouldCreateCycle(h.adj, j, i)) return null;
  h.adj[j][i] = 1;
  return h;
}
