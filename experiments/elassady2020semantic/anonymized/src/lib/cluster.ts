import { hash01 } from './layout';
import type { ClusterEditOp, ClusterTree, Concept, ConceptFeatures, Doc, TrainingSet } from './types';
import { weightedMatrix } from './text';

function dist2(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s;
}

/** Deterministic k-means++ (seeded by document ids). */
export function kmeans(X: number[][], k: number, seedKeys: string[]): number[] {
  const n = X.length;
  if (n === 0) return [];
  k = Math.min(k, n);
  const centers: number[][] = [X[Math.floor(hash01(seedKeys.join('|')) * n)].slice()];
  while (centers.length < k) {
    const d = X.map((x) => Math.min(...centers.map((c) => dist2(x, c))));
    const total = d.reduce((s, v) => s + v, 0);
    if (total === 0) break;
    let r = hash01(`${centers.length}:${seedKeys[centers.length % n]}`) * total;
    let idx = 0;
    while (idx < n - 1 && r > d[idx]) r -= d[idx++];
    centers.push(X[idx].slice());
  }
  let labels = X.map(() => 0);
  for (let it = 0; it < 100; it++) {
    const next = X.map((x) => {
      let best = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const dd = dist2(x, c);
        if (dd < bd) (bd = dd), (best = j);
      });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    centers.forEach((c, j) => {
      const members = X.filter((_, i) => labels[i] === j);
      if (members.length) for (let f = 0; f < c.length; f++) c[f] = members.reduce((s, m) => s + m[f], 0) / members.length;
    });
    if (!changed && it > 0) break;
  }
  return labels;
}

export function silhouette(X: number[][], labels: number[]): number {
  const n = X.length;
  const ks = [...new Set(labels)];
  if (ks.length < 2) return -1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const meanTo = (k: number) => {
      const idx = labels.map((l, j) => (l === k && j !== i ? j : -1)).filter((j) => j >= 0);
      return idx.length ? idx.reduce((s, j) => s + Math.sqrt(dist2(X[i], X[j])), 0) / idx.length : 0;
    };
    const a = meanTo(labels[i]);
    const b = Math.min(...ks.filter((k) => k !== labels[i]).map(meanTo));
    total += Math.max(a, b) ? (b - a) / Math.max(a, b) : 0;
  }
  return total / n;
}

/** Name a cluster after the concepts with the highest mean score among its documents. */
export function nameCluster(docIdx: number[], features: ConceptFeatures, concepts: Concept[]): string {
  if (!docIdx.length) return 'Empty';
  const means = features.conceptIds.map((_, j) =>
    features.weights[j] > 0 ? docIdx.reduce((s, i) => s + features.scores[i][j], 0) / docIdx.length : 0,
  );
  const order = means.map((m, j) => [m, j] as const).filter(([m]) => m > 0.2).sort((a, b) => b[0] - a[0]);
  if (!order.length) return 'No clear concept';
  return order
    .slice(0, 2)
    .map(([, j]) => concepts.find((c) => c.id === features.conceptIds[j])?.name ?? '?')
    .join(' + ');
}

/** [tool_4 assign] r5_2 (+ r7) → r8: cluster documents; k is chosen by silhouette over 3…7. */
export function assignClusters(docs: Doc[], features: ConceptFeatures, concepts: Concept[]): ClusterTree {
  const { X } = weightedMatrix(features);
  const ids = docs.map((d) => d.id);
  let best = { s: -Infinity, labels: docs.map(() => 0) };
  for (let k = 3; k <= Math.min(7, docs.length); k++) {
    const labels = kmeans(X, k, ids);
    const s = silhouette(X, labels);
    if (s > best.s) best = { s, labels };
  }
  const groups = [...new Set(best.labels)].sort((a, b) => a - b);
  return {
    clusters: groups.map((g, i) => {
      const idx = best.labels.map((l, j) => (l === g ? j : -1)).filter((j) => j >= 0);
      return { id: i, name: nameCluster(idx, features, concepts), docIds: idx.map((j) => ids[j]) };
    }),
  };
}

/** [tool_4 modify] r8 + r17 + r18 → r8 (and the accept branch of P4): move documents between clusters. */
export function applyClusterEdit(
  tree: ClusterTree,
  docIds: string[],
  op: ClusterEditOp,
  newName?: string,
): ClusterTree {
  const moving = new Set(docIds);
  const clusters = tree.clusters.map((c) => ({ ...c, docIds: c.docIds.filter((d) => !moving.has(d)) }));
  if (op.kind === 'new') {
    const id = Math.max(-1, ...tree.clusters.map((c) => c.id)) + 1;
    clusters.push({ id, name: newName ?? `Cluster ${id + 1}`, docIds: [...docIds] });
  } else {
    const target = clusters.find((c) => c.id === op.to);
    if (!target) throw new Error(`Unknown cluster ${op.to}`);
    target.docIds.push(...docIds);
  }
  return { clusters: clusters.filter((c) => c.docIds.length > 0) };
}

export function clusterOf(tree: ClusterTree): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of tree.clusters) for (const d of c.docIds) m.set(d, c.id);
  return m;
}

/** [tool_4 modify] r9_1 + r8 + r25 → r9_2: relabel the training rows with the current clusters. */
export function relabel(data: TrainingSet, tree: ClusterTree): TrainingSet {
  const of = clusterOf(tree);
  return { ...data, y: data.docIds.map((d) => of.get(d) ?? -1) };
}

/** [tool_4 modify] r8 + r5 → r9_1: training rows = active concept scores, label = cluster. */
export function buildTrainingSet(
  docs: Doc[],
  features: ConceptFeatures,
  concepts: Concept[],
  tree: ClusterTree,
): TrainingSet {
  const { X, cols } = weightedMatrix(features);
  const of = clusterOf(tree);
  return {
    featureNames: cols.map((j) => concepts.find((c) => c.id === features.conceptIds[j])?.name ?? `f${j}`),
    X,
    y: docs.map((d) => of.get(d.id) ?? -1),
    docIds: docs.map((d) => d.id),
  };
}
