// Deterministic [tool …] operations of the design. Used by the web client; unit tested in tests/.
import type {
  Alignment,
  ComposedResult,
  Graph,
  GraphEmbedding,
  GrowLabel,
  MatchFilter,
  NodeScore,
  ProjectedPoint,
  QueryGraph,
  Rect,
} from './types.ts';

/** P1 [tool translate] r2 → r4: PCA of graph embeddings to 2-D. */
export function projectEmbeddings(r2: GraphEmbedding[]): ProjectedPoint[] {
  if (r2.length === 0) return [];
  const d = r2[0].vector.length;
  const mean = new Array(d).fill(0);
  for (const e of r2) e.vector.forEach((v, i) => (mean[i] += v / r2.length));
  const X = r2.map((e) => e.vector.map((v, i) => v - mean[i]));
  const cov = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => X.reduce((s, row) => s + row[i] * row[j], 0) / Math.max(1, X.length - 1)),
  );
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => (i === c ? 1 : 0.5 / (i + 1)));
    for (let it = 0; it < 200; it++) {
      let w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const p of comps) {
        const dot = w.reduce((s, x, j) => s + x * p[j], 0);
        w = w.map((x, j) => x - dot * p[j]);
      }
      const n = Math.hypot(...w) || 1;
      v = w.map((x) => x / n);
    }
    comps.push(v);
  }
  return r2.map((e, k) => ({
    graphId: e.graphId,
    x: X[k].reduce((s, x, j) => s + x * comps[0][j], 0),
    y: X[k].reduce((s, x, j) => s + x * comps[1][j], 0),
  }));
}

/** P2 [tool extract] r5 + r6 → r7: induced subgraph of nodes inside the brush rectangle. */
export function extractQuery(
  r5: Graph,
  positions: Record<string, { x: number; y: number }>,
  r6: Rect,
): QueryGraph {
  const [xa, xb] = [Math.min(r6.x0, r6.x1), Math.max(r6.x0, r6.x1)];
  const [ya, yb] = [Math.min(r6.y0, r6.y1), Math.max(r6.y0, r6.y1)];
  const inside = new Set(
    r5.nodes
      .filter((n) => {
        const p = positions[n.id];
        return p && p.x >= xa && p.x <= xb && p.y >= ya && p.y <= yb;
      })
      .map((n) => n.id),
  );
  const idMap = new Map<string, string>();
  let k = 0;
  for (const n of r5.nodes) if (inside.has(n.id)) idMap.set(n.id, `q${k++}`);
  return {
    nodes: r5.nodes
      .filter((n) => inside.has(n.id))
      .map((n) => ({ id: idMap.get(n.id)!, label: n.label, source: { graphId: r5.id, nodeId: n.id } })),
    edges: r5.edges
      .filter(([a, b]) => inside.has(a) && inside.has(b))
      .map(([a, b]) => [idMap.get(a)!, idMap.get(b)!] as [string, string]),
  };
}

/** Connected components of a query (used to warn about disconnected patterns). */
export function componentCount(q: QueryGraph): number {
  const parent = new Map(q.nodes.map((n) => [n.id, n.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const [a, b] of q.edges) parent.set(find(a), find(b));
  return new Set(q.nodes.map((n) => find(n.id))).size;
}

/**
 * P3/P7 [tool assign] r9 → r10: one-to-one assignment of query nodes to target nodes per graph,
 * maximising total score (exact search for small queries, greedy fallback for large ones).
 */
export function assignAlignment(r9: NodeScore[]): Alignment[] {
  const byGraph = new Map<string, NodeScore[]>();
  for (const s of r9) {
    if (!byGraph.has(s.graphId)) byGraph.set(s.graphId, []);
    byGraph.get(s.graphId)!.push(s);
  }
  const out: Alignment[] = [];
  for (const [graphId, rows] of byGraph) {
    const qNodes = [...new Set(rows.map((r) => r.queryNode))];
    const cands = new Map<string, NodeScore[]>();
    for (const q of qNodes)
      cands.set(q, rows.filter((r) => r.queryNode === q).sort((a, b) => b.score - a.score).slice(0, 6));
    let best: NodeScore[] = [];
    let bestScore = -1;
    if (qNodes.length <= 8) {
      const used = new Set<string>();
      const cur: NodeScore[] = [];
      const rec = (i: number, total: number) => {
        if (i === qNodes.length) {
          if (total > bestScore) {
            bestScore = total;
            best = [...cur];
          }
          return;
        }
        let any = false;
        for (const c of cands.get(qNodes[i])!) {
          if (used.has(c.targetNode)) continue;
          any = true;
          used.add(c.targetNode);
          cur.push(c);
          rec(i + 1, total + c.score);
          cur.pop();
          used.delete(c.targetNode);
        }
        if (!any) rec(i + 1, total); // query node left unassigned
      };
      rec(0, 0);
    } else {
      const used = new Set<string>();
      const usedQ = new Set<string>();
      for (const r of [...rows].sort((a, b) => b.score - a.score)) {
        if (used.has(r.targetNode) || usedQ.has(r.queryNode)) continue;
        used.add(r.targetNode);
        usedQ.add(r.queryNode);
        best.push(r);
      }
    }
    for (const b of best) out.push({ graphId, queryNode: b.queryNode, targetNode: b.targetNode, score: b.score });
  }
  return out;
}

/** P5 [tool select] r15 + r8 → r16 */
export function filterMatches(r15: MatchFilter, r8: Graph[]): Graph[] {
  return r8.filter(
    (g) =>
      g.nodes.length >= r15.minNodes &&
      g.nodes.length <= r15.maxNodes &&
      (!r15.mustContainLabel || g.nodes.some((n) => n.label === r15.mustContainLabel)) &&
      (!r15.nameContains || g.name.toLowerCase().includes(r15.nameContains.toLowerCase())),
  );
}

/**
 * P6 [tool modify] r7/r19_n + r18 → r19_{n+1}: grow the pattern by attaching one new node with
 * label r18 to the query node with the lowest degree (ties: earliest node not yet grown from).
 */
export function growQuery(q: QueryGraph, r18: GrowLabel, round: number): QueryGraph {
  const deg = new Map(q.nodes.map((n) => [n.id, 0]));
  for (const [a, b] of q.edges) {
    deg.set(a, (deg.get(a) ?? 0) + 1);
    deg.set(b, (deg.get(b) ?? 0) + 1);
  }
  const grown = new Set(q.nodes.filter((n) => n.id.startsWith('g')).map((n) => n.id));
  const anchor =
    [...q.nodes]
      .filter((n) => !grown.has(n.id))
      .sort((a, b) => (deg.get(a.id)! - deg.get(b.id)!) || 0)[0] ?? q.nodes[0];
  const id = `g${round}`;
  return {
    nodes: [...q.nodes, { id, label: r18 }],
    edges: anchor ? [...q.edges, [anchor.id, id]] : q.edges,
  };
}

/** P6 [tool compose] r8/r21 + r20/r22 → r21: keep graphs still matching, remember the round. */
export function composeResults(prev: ComposedResult, matchedIds: string[], round: number): ComposedResult {
  const keep = new Set(matchedIds);
  const survivedRound = { ...prev.survivedRound };
  for (const id of keep) survivedRound[id] = round;
  return { graphs: prev.graphs.filter((g) => keep.has(g.id)), survivedRound };
}

export function initialComposed(r8: Graph[]): ComposedResult {
  return { graphs: r8, survivedRound: Object.fromEntries(r8.map((g) => [g.id, 0])) };
}

export const MAX_GROW_ROUNDS = 4;
