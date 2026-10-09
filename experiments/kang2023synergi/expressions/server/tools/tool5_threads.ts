// tool_5: select relevant contexts, compose them into a thread hierarchy, compose labels into it.
import type { CitationContext, ThreadNode } from "../../shared/types.ts";
import { cosine } from "../provider.ts";

export const MAX_RELEVANT = 80;
export const MIN_RELEVANCE = 0.05;

/** [tool_5 select] citation_contexts + citation_embeddings (+ selected_clips) -> relevant_contexts + relevant_embeddings */
export function selectRelevant(contexts: CitationContext[], vecs: number[][], clipVecs: number[][]) {
  const scored = contexts.map((c, i) => ({
    c: { ...c, relevance: Math.max(...clipVecs.map((q) => cosine(q, vecs[i]))) },
    v: vecs[i],
  }));
  scored.sort((a, b) => b.c.relevance! - a.c.relevance!);
  let kept = scored.filter((s) => s.c.relevance! >= MIN_RELEVANCE).slice(0, MAX_RELEVANT);
  if (kept.length < 8) kept = scored.slice(0, Math.min(MAX_RELEVANT, scored.length)); // never return an empty hierarchy
  return { relevantContexts: kept.map((s) => s.c), relevantEmbeddings: kept.map((s) => s.v) };
}

interface Dendro {
  members: number[];
  height: number;
  left?: Dendro;
  right?: Dendro;
}

/** Average-linkage agglomerative clustering on cosine distance. */
export function agglomerate(vecs: number[][]): Dendro {
  const n = vecs.length;
  let clusters: Dendro[] = vecs.map((_, i) => ({ members: [i], height: 0 }));
  const sim = vecs.map((a) => vecs.map((b) => cosine(a, b)));
  const avg = (a: Dendro, b: Dendro) => {
    let s = 0;
    for (const i of a.members) for (const j of b.members) s += sim[i][j];
    return s / (a.members.length * b.members.length);
  };
  if (n === 0) return { members: [], height: 0 };
  while (clusters.length > 1) {
    let best = -Infinity;
    let bi = 0;
    let bj = 1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const s = avg(clusters[i], clusters[j]);
        if (s > best) {
          best = s;
          bi = i;
          bj = j;
        }
      }
    const merged: Dendro = {
      members: [...clusters[bi].members, ...clusters[bj].members],
      height: 1 - best,
      left: clusters[bi],
      right: clusters[bj],
    };
    clusters = clusters.filter((_, k) => k !== bi && k !== bj);
    clusters.push(merged);
  }
  return clusters[0];
}

/** Cut a dendrogram into up to k groups of size >= 2 (singletons become outliers). */
function cut(root: Dendro, k: number): { groups: Dendro[]; outliers: number[] } {
  let groups: Dendro[] = [root];
  const outliers: number[] = [];
  for (let guard = 0; guard < 200 && groups.length < k; guard++) {
    const splittable = groups.filter((g) => g.left && g.right).sort((a, b) => b.height - a.height)[0];
    if (!splittable) break;
    groups = groups.filter((g) => g !== splittable);
    for (const child of [splittable.left!, splittable.right!]) {
      if (child.members.length >= 2) groups.push(child);
      else outliers.push(...child.members);
    }
  }
  return { groups: groups.sort((a, b) => b.members.length - a.members.length), outliers };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** [tool_5 compose] relevant_contexts + relevant_embeddings -> thread_hierarchy_1 (unlabeled tree) */
export function composeHierarchy(contexts: CitationContext[], vecs: number[][]): ThreadNode {
  const root = agglomerate(vecs);
  let counter = 0;
  const ids = (m: number[]) => m.map((i) => contexts[i].id);
  const build = (d: Dendro, depth: number): ThreadNode => {
    const node: ThreadNode = { id: `t${counter++}`, contextIds: ids(d.members), children: [] };
    if (depth >= 2 || d.members.length < 6) return node;
    const k = depth === 0 ? clamp(Math.round(Math.sqrt(d.members.length / 2)), 3, 6) : clamp(Math.round(Math.sqrt(d.members.length / 2)), 2, 4);
    const { groups, outliers } = cut(d, k);
    if (groups.length < 2) return node;
    node.children = groups.map((g) => build(g, depth + 1));
    if (depth === 0 && outliers.length >= 2) node.children.push({ id: `t${counter++}`, contextIds: ids(outliers), children: [] });
    return node;
  };
  return build(root, 0);
}

/** [tool_5 compose] thread_hierarchy_1 + thread_labels_1 -> thread_hierarchy_2 */
export function applyLabels(tree: ThreadNode, labels: { id: string; label: string; summary: string }[]): ThreadNode {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const rec = (n: ThreadNode): ThreadNode => ({
    ...n,
    label: byId.get(n.id)?.label ?? n.label ?? (n.id === "t0" ? "All threads" : "Unlabeled thread"),
    summary: byId.get(n.id)?.summary ?? n.summary,
    children: n.children.map(rec),
  });
  return rec(tree);
}
