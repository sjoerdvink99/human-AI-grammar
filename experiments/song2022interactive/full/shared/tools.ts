// Deterministic [tool …] steps of the design. Shared by server and client.
import type {
  AlignmentScore,
  ApproxMatch,
  AttributeConstraints,
  Correspondence,
  DatabaseOverview,
  Graph,
  Match,
  MatchEmbeddings,
} from './types';

export function adjacency(g: Graph): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const n of g.nodes) adj.set(n.id, new Set());
  for (const e of g.edges) {
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  }
  return adj;
}

export function isConnected(g: Graph): boolean {
  if (g.nodes.length === 0) return false;
  const adj = adjacency(g);
  const seen = new Set<string>([g.nodes[0].id]);
  const stack = [g.nodes[0].id];
  while (stack.length) {
    const v = stack.pop()!;
    for (const w of adj.get(v) ?? []) if (!seen.has(w)) (seen.add(w), stack.push(w));
  }
  return seen.size === g.nodes.length;
}

/** Compact text form used in model prompts. */
export function graphToText(g: Graph): string {
  const nodes = g.nodes.map((n) => `${n.id}:${n.label}`).join(' ');
  const edges = g.edges.map((e) => `${e.source}-${e.target}`).join(' ');
  return `${g.id} [category=${g.category}] nodes: ${nodes} | edges: ${edges}`;
}

// ---------------------------------------------------------------- process 1
/** [tool translate] graph_database + match_embeddings -> database_overview (data part). */
export function buildOverview(db: Graph[], emb: MatchEmbeddings): DatabaseOverview {
  const ids = db.map((g) => g.id);
  const X = ids.map((id) => emb[id] ?? []);
  const proj = pca2(X);
  const maxSize = Math.max(...db.map((g) => g.nodes.length));
  const binWidth = 2;
  const bins = new Map<number, number>();
  for (let b = 0; b <= maxSize; b += binWidth) bins.set(b, 0);
  for (const g of db) {
    const b = Math.floor(g.nodes.length / binWidth) * binWidth;
    bins.set(b, (bins.get(b) ?? 0) + 1);
  }
  const cat = new Map<string, number>();
  const lab = new Map<string, number>();
  for (const g of db) {
    cat.set(g.category, (cat.get(g.category) ?? 0) + 1);
    for (const n of g.nodes) lab.set(n.label, (lab.get(n.label) ?? 0) + 1);
  }
  return {
    points: db.map((g, i) => ({ graphId: g.id, x: proj[i][0], y: proj[i][1], category: g.category, size: g.nodes.length })),
    sizeHistogram: [...bins].map(([bin, count]) => ({ bin, count })),
    categoryCounts: [...cat].map(([category, count]) => ({ category, count })),
    labelCounts: [...lab].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
  };
}

/** 2-D PCA via power iteration on standardized vectors. */
export function pca2(X: number[][]): [number, number][] {
  const n = X.length;
  const d = Math.max(0, ...X.map((r) => r.length));
  if (n === 0 || d === 0) return X.map(() => [0, 0]);
  const rows = X.map((r) => Array.from({ length: d }, (_, j) => r[j] ?? 0));
  const mean = Array.from({ length: d }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / n);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - mean[j]) ** 2, 0) / n) || 1);
  const Z = rows.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]));
  const C = Array.from({ length: d }, (_, a) =>
    Array.from({ length: d }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / n),
  );
  const comps: number[][] = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: d }, (_, j) => Math.cos(j + k + 1));
    for (let it = 0; it < 200; it++) {
      let w = C.map((row) => row.reduce((s, c, j) => s + c * v[j], 0));
      for (const u of comps) {
        const dot = w.reduce((s, x, j) => s + x * u[j], 0);
        w = w.map((x, j) => x - dot * u[j]);
      }
      const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      v = w.map((x) => x / norm);
    }
    comps.push(v);
  }
  return Z.map((r) => [r.reduce((s, x, j) => s + x * comps[0][j], 0), r.reduce((s, x, j) => s + x * comps[1][j], 0)]);
}

// ---------------------------------------------------------------- process 2
/** [tool extract] source_graph + query_region -> query_graph (induced subgraph with attributes). */
export function extractQueryGraph(source: Graph, region: string[]): Graph {
  const keep = new Set(region);
  return {
    id: `query(${source.id})`,
    category: source.category,
    nodes: source.nodes.filter((n) => keep.has(n.id)).map((n) => ({ ...n })),
    edges: source.edges.filter((e) => keep.has(e.source) && keep.has(e.target)).map((e) => ({ ...e })),
  };
}

// ---------------------------------------------------------------- process 3 / 7
/**
 * [tool assign] alignment_scores -> node_correspondences.
 * Resolves conflicting assignments with the Hungarian algorithm per graph (maximising total score).
 */
export function assignCorrespondences(scores: AlignmentScore[], query: Graph | ((graphId: string) => Graph)): Correspondence[] {
  const byGraph = new Map<string, AlignmentScore[]>();
  for (const s of scores) {
    if (!byGraph.has(s.graphId)) byGraph.set(s.graphId, []);
    byGraph.get(s.graphId)!.push(s);
  }
  const out: Correspondence[] = [];
  for (const [graphId, rows] of byGraph) {
    const q = typeof query === 'function' ? query(graphId) : query;
    const qNodes = q.nodes.map((n) => n.id);
    const tNodes = [...new Set(rows.map((r) => r.targetNode))];
    const S = qNodes.map((qn) =>
      tNodes.map((tn) => {
        const r = rows.find((x) => x.queryNode === qn && x.targetNode === tn);
        return r ? r.score : 0;
      }),
    );
    const assignment = hungarianMax(S);
    assignment.forEach((j, i) => {
      if (j >= 0 && S[i][j] > 0) out.push({ graphId, queryNode: qNodes[i], targetNode: tNodes[j], score: S[i][j] });
    });
  }
  return out;
}

/** Hungarian algorithm (rectangular, maximisation). Returns column index per row, or -1. */
export function hungarianMax(S: number[][]): number[] {
  const nr = S.length;
  const nc = nr ? Math.max(...S.map((r) => r.length)) : 0;
  if (nr === 0) return [];
  if (nc === 0) return S.map(() => -1);
  const n = Math.max(nr, nc);
  const maxV = Math.max(0, ...S.flat());
  // cost matrix (1-indexed algorithm), padded with maxV cost (=score 0)
  const a: number[][] = Array.from({ length: n + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= n; j++) a[i][j] = maxV - (i <= nr && j <= nc ? (S[i - 1][j - 1] ?? 0) : 0);
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++)
        if (!used[j]) {
          const cur = a[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) (minv[j] = cur), (way[j] = j0);
          if (minv[j] < delta) (delta = minv[j]), (j1 = j);
        }
      for (let j = 0; j <= n; j++)
        if (used[j]) (u[p[j]] += delta), (v[j] -= delta);
        else minv[j] -= delta;
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const res = new Array(nr).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j] >= 1 && p[j] <= nr && j <= nc) res[p[j] - 1] = j - 1;
  return res;
}

// ---------------------------------------------------------------- process 5
/** [tool select] attribute_constraints + matching_graphs -> filtered_matches */
export function filterMatches<M extends Match>(matches: M[], db: Graph[], c: AttributeConstraints): M[] {
  const byId = new Map(db.map((g) => [g.id, g]));
  return matches.filter((m) => {
    const g = byId.get(m.graphId);
    if (!g) return false;
    if (c.categories.length && !c.categories.includes(g.category)) return false;
    if (c.minNodes != null && g.nodes.length < c.minNodes) return false;
    if (c.maxNodes != null && g.nodes.length > c.maxNodes) return false;
    for (const r of c.requiredLabels) {
      const count = g.nodes.filter((n) => n.label === r.label).length;
      if (count < r.min) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------- process 6
/**
 * [tool modify] query -> perturbed query: remove a lowest-degree node and its edges.
 * Ties broken by choosing the last node in order. Returns the perturbed graph and whether it is still connected.
 */
export function perturbQuery(q: Graph, step: number): { graph: Graph; removed: string; connected: boolean } | null {
  if (q.nodes.length <= 2) return null;
  const adj = adjacency(q);
  let removed = q.nodes[q.nodes.length - 1].id;
  let best = Infinity;
  for (const n of q.nodes) {
    const d = adj.get(n.id)!.size;
    if (d <= best) (best = d), (removed = n.id);
  }
  const graph: Graph = {
    id: `${q.id.replace(/~\d+$/, '')}~${step}`,
    category: q.category,
    nodes: q.nodes.filter((n) => n.id !== removed),
    edges: q.edges.filter((e) => e.source !== removed && e.target !== removed),
  };
  return { graph, removed, connected: isConnected(graph) };
}

/** [tool compose] accumulated + newly retrieved -> approximate_matches (deduplicated, exact matches excluded). */
export function composeMatches(
  accumulated: ApproxMatch[],
  fresh: Match[],
  step: number,
  queryId: string,
  exclude: Set<string>,
): ApproxMatch[] {
  const have = new Set(accumulated.map((m) => m.graphId));
  const added = fresh
    .filter((m) => !have.has(m.graphId) && !exclude.has(m.graphId))
    .map((m) => ({ ...m, step, queryId }));
  return [...accumulated, ...added];
}
