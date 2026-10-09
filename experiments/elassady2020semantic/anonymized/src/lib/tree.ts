import type { DTNode, TrainingSet } from './types';

function counts(y: number[]): Record<number, number> {
  const c: Record<number, number> = {};
  for (const v of y) c[v] = (c[v] ?? 0) + 1;
  return c;
}

function gini(y: number[]): number {
  if (!y.length) return 0;
  const c = counts(y);
  return 1 - Object.values(c).reduce((s, v) => s + (v / y.length) ** 2, 0);
}

function majority(c: Record<number, number>): number {
  let best = -1;
  let bv = -1;
  for (const [k, v] of Object.entries(c)) if (v > bv) (bv = v), (best = Number(k));
  return best;
}

export interface TrainOptions {
  maxDepth: number;
  minLeaf: number;
}

/** [model_2 train] r9 → r10: a CART decision tree (Gini) predicting the cluster from concept scores. */
export function trainTree(data: TrainingSet, opts: TrainOptions = { maxDepth: 3, minLeaf: 2 }): DTNode {
  const rows = data.y.map((_, i) => i).filter((i) => data.y[i] >= 0);
  const build = (idx: number[], depth: number, id: string): DTNode => {
    const y = idx.map((i) => data.y[i]);
    const c = counts(y);
    const node: DTNode = { id, counts: c, prediction: majority(c), docIds: idx.map((i) => data.docIds[i]) };
    if (depth >= opts.maxDepth || Object.keys(c).length < 2 || idx.length < 2 * opts.minLeaf) return node;
    const parent = gini(y);
    let best: { gain: number; f: number; t: number; l: number[]; r: number[] } | null = null;
    for (let f = 0; f < data.featureNames.length; f++) {
      const vals = [...new Set(idx.map((i) => data.X[i][f]))].sort((a, b) => a - b);
      for (let v = 0; v < vals.length - 1; v++) {
        const t = (vals[v] + vals[v + 1]) / 2;
        const l = idx.filter((i) => data.X[i][f] <= t);
        const r = idx.filter((i) => data.X[i][f] > t);
        if (l.length < opts.minLeaf || r.length < opts.minLeaf) continue;
        const g =
          parent -
          (l.length / idx.length) * gini(l.map((i) => data.y[i])) -
          (r.length / idx.length) * gini(r.map((i) => data.y[i]));
        if (!best || g > best.gain + 1e-12) best = { gain: g, f, t, l, r };
      }
    }
    if (!best || best.gain <= 1e-9) return node;
    node.split = { feature: best.f, featureName: data.featureNames[best.f], threshold: +best.t.toFixed(3) };
    node.left = build(best.l, depth + 1, id + 'L');
    node.right = build(best.r, depth + 1, id + 'R');
    return node;
  };
  return build(rows, 0, 'n');
}

export function findNode(root: DTNode, id: string): DTNode | undefined {
  if (root.id === id) return root;
  return (root.left && findNode(root.left, id)) || (root.right && findNode(root.right, id)) || undefined;
}

/** Human-readable rule for the path from the root to node `id`. */
export function pathRule(root: DTNode, id: string): string[] {
  const out: string[] = [];
  let n: DTNode | undefined = root;
  while (n && n.id !== id && n.split) {
    const goLeft = id.startsWith(n.left!.id);
    out.push(`${n.split.featureName} ${goLeft ? '≤' : '>'} ${n.split.threshold}`);
    n = goLeft ? n.left : n.right;
  }
  return out;
}

/** [tool_4 select] r13 + r10 → r14: documents that reach the selected node. */
export function docsAtNode(root: DTNode, id: string): string[] {
  return findNode(root, id)?.docIds ?? [];
}

export function leafFor(root: DTNode, x: number[]): DTNode {
  let n = root;
  while (n.split) n = x[n.split.feature] <= n.split.threshold ? n.left! : n.right!;
  return n;
}

export function accuracy(root: DTNode, data: TrainingSet): number {
  const idx = data.y.map((_, i) => i).filter((i) => data.y[i] >= 0);
  if (!idx.length) return 0;
  return idx.filter((i) => leafFor(root, data.X[i]).prediction === data.y[i]).length / idx.length;
}

export function depthOf(n: DTNode): number {
  return n.split ? 1 + Math.max(depthOf(n.left!), depthOf(n.right!)) : 0;
}
