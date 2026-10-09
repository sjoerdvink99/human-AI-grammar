/**
 * tool_5: citation-context filtering (select), agglomerative clustering + hierarchy
 * construction (compose), and thread merging/assembly (compose, in assemble.ts).
 */
import type { CitationContext, ThreadNode } from '../types.js';
import { cosine, mean } from '../model/embeddings.js';

export const FILTER = { minRelevance: 0.25, keepFraction: 0.5, max: 120, min: 12, dedupe: 0.95 };

/** tool_5 select: keep citing sentences relevant to the selected clips. */
export function filterContexts(
  contexts: CitationContext[],
  embeddings: number[][],
  clipEmbeddings: number[][],
): { relevant: CitationContext[]; relevantEmbeddings: number[][] } {
  const scored = contexts.map((c, i) => {
    const rel = Math.max(...clipEmbeddings.map((ce) => cosine(ce, embeddings[i])), cosine(mean(clipEmbeddings), embeddings[i]));
    return { c: { ...c, relevance: rel }, e: embeddings[i], rel };
  });
  scored.sort((a, b) => b.rel - a.rel);
  const quota = Math.max(FILTER.min, Math.min(FILTER.max, Math.round(scored.length * FILTER.keepFraction)));
  const kept: typeof scored = [];
  for (const s of scored) {
    if (kept.length >= quota) break;
    if (s.rel < FILTER.minRelevance && kept.length >= FILTER.min) break;
    if (kept.some((k) => cosine(k.e, s.e) > FILTER.dedupe)) continue; // near-duplicate sentence
    kept.push(s);
  }
  return { relevant: kept.map((k) => k.c), relevantEmbeddings: kept.map((k) => k.e) };
}

/**
 * Ward-linkage agglomerative clustering (as in fastcluster's `linkage(method='ward')`) on
 * unit-normalized embeddings, where squared Euclidean distance = 2(1 - cosine).
 * Returns a merge list like scipy/fastcluster.
 */
export function agglomerate(vecs: number[][]): [number, number, number][] {
  const n = vecs.length;
  const D: number[][] = vecs.map((a) => vecs.map((b) => 2 * (1 - cosine(a, b))));
  const size = new Map<number, number>();
  const active = new Map<number, number>(); // cluster id -> matrix row
  for (let i = 0; i < n; i++) {
    active.set(i, i);
    size.set(i, 1);
  }
  const merges: [number, number, number][] = [];
  let nextId = n;
  while (active.size > 1) {
    let best: [number, number, number] = [-1, -1, Infinity];
    const keys = [...active.keys()];
    for (let x = 0; x < keys.length; x++)
      for (let y = x + 1; y < keys.length; y++) {
        const d = D[active.get(keys[x])!][active.get(keys[y])!];
        if (d < best[2]) best = [keys[x], keys[y], d];
      }
    const [a, b, d] = best;
    const ra = active.get(a)!;
    const rb = active.get(b)!;
    const sa = size.get(a)!;
    const sb = size.get(b)!;
    for (const [k, rk] of active) {
      if (k === a || k === b) continue;
      const sk = size.get(k)!;
      // Lance–Williams update for Ward's method
      const nd = ((sa + sk) * D[ra][rk] + (sb + sk) * D[rb][rk] - sk * d) / (sa + sb + sk);
      D[ra][rk] = D[rk][ra] = nd;
    }
    active.delete(a);
    active.delete(b);
    active.set(nextId, ra);
    size.set(nextId, sa + sb);
    merges.push([a, b, d]);
    nextId++;
  }
  return merges;
}

/** Flat cluster assignment when the dendrogram is cut into k clusters (fcluster maxclust). */
export function cutTree(n: number, merges: [number, number, number][], k: number): number[] {
  const parent = new Map<number, number>();
  const stop = Math.max(0, n - Math.max(1, Math.min(k, n)));
  for (let i = 0; i < stop; i++) {
    const [a, b] = merges[i];
    parent.set(a, n + i);
    parent.set(b, n + i);
  }
  const root = (x: number): number => (parent.has(x) ? root(parent.get(x)!) : x);
  const ids = new Map<number, number>();
  return Array.from({ length: n }, (_, i) => {
    const r = root(i);
    if (!ids.has(r)) ids.set(r, ids.size);
    return ids.get(r)!;
  });
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** tool_5 compose: three-level hierarchy of clustered citing sentences (thread_hierarchy_1). */
export function clusterHierarchy(contexts: CitationContext[], embeddings: number[][]): ThreadNode {
  const n = contexts.length;
  const root: ThreadNode = { id: 't', level: 0, children: [], contextIds: contexts.map((c) => c.id) };
  if (n === 0) return root;
  const merges = agglomerate(embeddings);
  const k1 = clamp(Math.round(n / 20), 2, 7);
  const k2 = clamp(Math.round(n / 8), k1, 18);
  const k3 = clamp(Math.round(n / 3.5), k2, 40);
  const cuts = [cutTree(n, merges, k1), cutTree(n, merges, k2), cutTree(n, merges, k3)];

  const build = (members: number[], level: number, path: string): ThreadNode[] => {
    const groups = new Map<number, number[]>();
    for (const m of members) {
      const g = cuts[level - 1][m];
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(m);
    }
    return [...groups.values()]
      .sort((a, b) => b.length - a.length)
      .map((ms, i) => {
        const id = `${path}.${i + 1}`;
        const node: ThreadNode = { id, level, children: [], contextIds: ms.map((m) => contexts[m].id) };
        if (level < 3) node.children = build(ms, level + 1, id);
        return node;
      });
  };
  root.children = build(
    contexts.map((_, i) => i),
    1,
    't',
  );
  collapseSingleChildren(root);
  return root;
}

/** Hierarchy construction: a thread whose only child covers the same contexts is collapsed. */
function collapseSingleChildren(node: ThreadNode) {
  for (const c of node.children) collapseSingleChildren(c);
  if (node.level > 0 && node.children.length === 1) node.children = node.children[0].children;
}

/** Order context ids within a thread by centrality (closest to the thread centroid first). */
export function centroidOf(ids: string[], embById: Map<string, number[]>): number[] {
  return mean(ids.map((id) => embById.get(id)!).filter(Boolean));
}
