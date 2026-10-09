import { clusterOf } from './cluster';
import { pathRule } from './tree';
import type { ClusterTree, DTNode, Suggestion } from './types';

function leaves(n: DTNode): DTNode[] {
  return n.split ? [...leaves(n.left!), ...leaves(n.right!)] : [n];
}

/**
 * [tool_5 evaluate] r8 + r10 → r19: per-document disagreement between the cluster a document is in (r8)
 * and the cluster its decision-tree leaf predicts (r10). 0 = agree; otherwise the leaf's purity for the
 * predicted cluster, i.e. how strongly the explanation argues for moving it.
 */
export function disagreement(tree: ClusterTree, dt: DTNode): Map<string, number> {
  const of = clusterOf(tree);
  const live = new Set(tree.clusters.map((c) => c.id));
  const out = new Map<string, number>();
  for (const leaf of leaves(dt)) {
    const total = Object.values(leaf.counts).reduce((s, v) => s + v, 0);
    const purity = total ? (leaf.counts[leaf.prediction] ?? 0) / total : 0;
    for (const d of leaf.docIds) {
      const actual = of.get(d);
      out.set(d, actual === undefined || actual === leaf.prediction || !live.has(leaf.prediction) ? 0 : +purity.toFixed(3));
    }
  }
  return out;
}

/** [tool_5 assign] r19 → r20: one reassignment suggestion per disagreeing document, strongest first. */
export function makeSuggestions(tree: ClusterTree, dt: DTNode, scores: Map<string, number>, rejected: Set<string>): Suggestion[] {
  const of = clusterOf(tree);
  const out: Suggestion[] = [];
  for (const leaf of leaves(dt)) {
    for (const docId of leaf.docIds) {
      const s = scores.get(docId) ?? 0;
      if (s <= 0 || rejected.has(`${docId}->${leaf.prediction}`)) continue;
      out.push({
        docId,
        from: of.get(docId)!,
        to: leaf.prediction,
        confidence: s,
        rule: pathRule(dt, leaf.id).join(' ∧ ') || '(root)',
      });
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence || a.docId.localeCompare(b.docId));
}
