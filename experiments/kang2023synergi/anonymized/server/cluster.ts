// tool_5 compose: snippets (r11) + vectors (r12) -> hierarchical cluster tree (r13_1).
// Average-linkage agglomerative clustering on cosine distance, then the binary
// dendrogram is cut into a two-level tree (themes -> sub-themes -> snippets).
import type { ClusterNode } from "../shared/types.ts";

interface Dendro {
  ids: string[]; // snippet ids under this node
  dist: number; // merge distance (0 for leaves)
  left?: Dendro;
  right?: Dendro;
}

export function cosineDistance(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 1;
  return 1 - dot / Math.sqrt(na * nb);
}

export function agglomerate(ids: string[], vectors: number[][]): Dendro {
  const n = ids.length;
  if (n === 0) return { ids: [], dist: 0 };
  // pairwise distances between original points
  const D: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) D[i][j] = D[j][i] = cosineDistance(vectors[i], vectors[j]);
  let clusters: { node: Dendro; members: number[] }[] = ids.map((id, i) => ({ node: { ids: [id], dist: 0 }, members: [i] }));
  const avg = (a: number[], b: number[]) => {
    let s = 0;
    for (const i of a) for (const j of b) s += D[i][j];
    return s / (a.length * b.length);
  };
  while (clusters.length > 1) {
    let best = Infinity, bi = 0, bj = 1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const d = avg(clusters[i].members, clusters[j].members);
        if (d < best) { best = d; bi = i; bj = j; }
      }
    const a = clusters[bi], b = clusters[bj];
    const merged = {
      node: { ids: [...a.node.ids, ...b.node.ids], dist: best, left: a.node, right: b.node },
      members: [...a.members, ...b.members],
    };
    clusters = clusters.filter((_, k) => k !== bi && k !== bj);
    clusters.push(merged);
  }
  return clusters[0].node;
}

/** Split the dendrogram into k groups by repeatedly opening the highest merge. */
function cut(root: Dendro, k: number): Dendro[] {
  let groups = [root];
  while (groups.length < k) {
    const splittable = groups.filter((g) => g.left && g.right);
    if (!splittable.length) break;
    const top = splittable.reduce((m, g) => (g.dist > m.dist ? g : m));
    groups = groups.flatMap((g) => (g === top ? [g.left!, g.right!] : [g]));
  }
  return groups.sort((a, b) => b.ids.length - a.ids.length);
}

let counter = 0;
const nid = (prefix: string) => `${prefix}${++counter}`;

export function buildClusterTree(ids: string[], vectors: number[][]): ClusterNode {
  const root = agglomerate(ids, vectors);
  const leaf = (id: string): ClusterNode => ({ id: nid("leaf-"), snippetId: id, children: [], size: 1 });
  const k1 = Math.max(2, Math.min(7, Math.round(Math.sqrt(ids.length / 2))));
  const top = cut(root, Math.min(k1, ids.length));
  const children: ClusterNode[] = top.map((g) => {
    if (g.ids.length <= 5) return { id: nid("c-"), children: g.ids.map(leaf), size: g.ids.length };
    const k2 = Math.min(4, Math.max(2, Math.round(g.ids.length / 5)));
    const subs = cut(g, k2).map((s) =>
      s.ids.length === 1 ? leaf(s.ids[0]) : { id: nid("c-"), children: s.ids.map(leaf), size: s.ids.length },
    );
    return { id: nid("c-"), children: subs, size: g.ids.length };
  });
  return { id: nid("root-"), children, size: ids.length };
}

/** internal (non-leaf, non-root) nodes, depth-first */
export function internalNodes(tree: ClusterNode): ClusterNode[] {
  const out: ClusterNode[] = [];
  const walk = (n: ClusterNode, depth: number) => {
    if (n.snippetId) return;
    if (depth > 0) out.push(n);
    n.children.forEach((c) => walk(c, depth + 1));
  };
  walk(tree, 0);
  return out;
}

export function leafSnippetIds(n: ClusterNode): string[] {
  return n.snippetId ? [n.snippetId] : n.children.flatMap(leafSnippetIds);
}
