// model_2: a learned, interpretable SL link predictor over the knowledge graph.
//   [model_2 train]   knowledge_graph + gene_features* -> trained_model
//   [model_2 predict] -> predictions (tabular) + interpretive_paths* (graph)
// Pair features = log(1 + weighted count of KG paths) per metapath (paths of length ≤ 3) plus cosine
// similarity of gene feature vectors. Logistic regression with L2, class-balanced.
// Path importance = metapath weight × path weight / (1 + metapath total for that pair) — its share
// of that metapath's contribution to the pair's score.

import type { GeneFeature, InterpretivePath, KnowledgeGraph, Prediction, TrainedModel } from "../../shared/types.ts";
import { pairKey, type Split } from "../pipeline/compose.ts";

const MAX_HOPS = 3;
const PATHS_PER_PAIR = 8;

interface RawPath {
  nodes: string[];
  relations: string[];
  weight: number;
  metapath: string;
}

export interface PathIndex {
  byPair: Map<string, RawPath[]>;
}

/** Enumerate simple paths (≤3 hops) between every gene pair. The direct a–b SL edge is never used. */
export function enumeratePaths(kg: KnowledgeGraph, genes: string[]): PathIndex {
  const type = new Map(kg.nodes.map((n) => [n.id, n.type]));
  const adj = new Map<string, { to: string; relation: string; weight: number }[]>();
  for (const e of kg.edges) {
    if (e.weight <= 0) continue;
    (adj.get(e.source) ?? adj.set(e.source, []).get(e.source)!).push({ to: e.target, relation: e.relation, weight: e.weight });
    (adj.get(e.target) ?? adj.set(e.target, []).get(e.target)!).push({ to: e.source, relation: e.relation, weight: e.weight });
  }
  const geneSet = new Set(genes);
  const byPair = new Map<string, RawPath[]>();
  const metapathOf = (nodes: string[], rels: string[]) => {
    const parts: string[] = [type.get(nodes[0])!];
    rels.forEach((r, i) => parts.push(r, type.get(nodes[i + 1])!));
    const fwd = parts.join("-");
    const rev = [...parts].reverse().join("-");
    return fwd < rev ? fwd : rev;
  };
  for (const src of genes) {
    const stack: { node: string; nodes: string[]; rels: string[]; w: number }[] = [{ node: src, nodes: [src], rels: [], w: 1 }];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur.rels.length >= MAX_HOPS) continue;
      for (const nb of adj.get(cur.node) ?? []) {
        if (cur.nodes.includes(nb.to)) continue;
        const nodes = [...cur.nodes, nb.to];
        const rels = [...cur.rels, nb.relation];
        const w = cur.w * nb.weight;
        if (geneSet.has(nb.to) && nb.to > src) {
          if (!(rels.length === 1 && nb.relation === "SL")) {
            const key = pairKey(src, nb.to);
            const list = byPair.get(key) ?? byPair.set(key, []).get(key)!;
            list.push({ nodes, relations: rels, weight: w, metapath: metapathOf(nodes, rels) });
          }
        }
        // Continue walking through any node type (genes included) up to MAX_HOPS.
        stack.push({ node: nb.to, nodes, rels, w });
      }
    }
  }
  return { byPair };
}

function metapathTotals(paths: RawPath[] | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of paths ?? []) m.set(p.metapath, (m.get(p.metapath) ?? 0) + p.weight);
  return m;
}

function cosine(a: number[], b: number[]) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

function pairVector(key: string, idx: PathIndex, metapaths: string[], feats: Map<string, number[]>, excluded: Set<string>): number[] {
  const totals = metapathTotals(idx.byPair.get(key));
  const [a, b] = key.split("|");
  return [...metapaths.map((m) => (excluded.has(m) ? 0 : Math.log1p(totals.get(m) ?? 0))), cosine(feats.get(a)!, feats.get(b)!)];
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export interface TrainResult {
  model: TrainedModel;
  index: PathIndex;
}

export function trainPredictor(kg: KnowledgeGraph, geneFeatures: GeneFeature[], split: Split, version: number): TrainResult {
  const index = enumeratePaths(kg, split.genes);
  const excluded = new Set(kg.excludedMetapaths);
  // Metapath vocabulary: every metapath seen on ≥ 2 training pairs.
  const freq = new Map<string, number>();
  for (const key of [...split.trainPositives, ...split.trainNegatives])
    for (const m of metapathTotals(index.byPair.get(key)).keys()) freq.set(m, (freq.get(m) ?? 0) + 1);
  const metapaths = [...freq.entries()].filter(([, c]) => c >= 2).map(([m]) => m).sort();

  const feats = new Map(geneFeatures.map((g) => [g.gene, g.vector]));
  const X: number[][] = [];
  const y: number[] = [];
  for (const k of split.trainPositives) (X.push(pairVector(k, index, metapaths, feats, excluded)), y.push(1));
  for (const k of split.trainNegatives) (X.push(pairVector(k, index, metapaths, feats, excluded)), y.push(0));
  const nPos = y.filter((v) => v === 1).length;
  const nNeg = y.length - nPos;
  const sw = y.map((v) => (v === 1 ? y.length / (2 * nPos) : y.length / (2 * nNeg)));

  const d = metapaths.length + 1;
  const w = Array(d).fill(0);
  let bias = 0;
  const lr = 0.1, l2 = 0.02, iters = 600;
  for (let it = 0; it < iters; it++) {
    const gw = Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < X.length; i++) {
      let z = bias;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const err = (sigmoid(z) - y[i]) * sw[i];
      for (let j = 0; j < d; j++) gw[j] += err * X[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) {
      if (j < metapaths.length && excluded.has(metapaths[j])) continue;
      w[j] -= lr * (gw[j] / X.length + l2 * w[j]);
    }
    bias -= lr * (gb / X.length);
  }
  return { model: { version, metapaths, weights: w, bias, excludedMetapaths: [...excluded] }, index };
}

export function predict(
  model: TrainedModel,
  index: PathIndex,
  geneFeatures: GeneFeature[],
  split: Split,
  geneDiseases: Map<string, string[]>,
): { predictions: Prediction[]; interpretivePaths: InterpretivePath[] } {
  const feats = new Map(geneFeatures.map((g) => [g.gene, g.vector]));
  const excluded = new Set(model.excludedMetapaths);
  const mIndex = new Map(model.metapaths.map((m, i) => [m, i]));
  const rows: Prediction[] = [];
  const interpretivePaths: InterpretivePath[] = [];
  const genes = split.genes;
  for (let i = 0; i < genes.length; i++)
    for (let j = i + 1; j < genes.length; j++) {
      const key = pairKey(genes[i], genes[j]);
      const x = pairVector(key, index, model.metapaths, feats, excluded);
      let z = model.bias;
      x.forEach((v, k) => (z += model.weights[k] * v));
      const [a, b] = key.split("|");
      const da = geneDiseases.get(a) ?? [];
      const db = geneDiseases.get(b) ?? [];
      const shared = da.filter((d) => db.includes(d));
      rows.push({
        geneA: a,
        geneB: b,
        score: sigmoid(z),
        rank: 0,
        known: split.trainPositives.has(key),
        heldOut: split.testPositives.has(key),
        diseases: shared.length ? shared : [...new Set([...da, ...db])],
      });
      const totals = metapathTotals(index.byPair.get(key));
      const scored = (index.byPair.get(key) ?? [])
        .filter((p) => mIndex.has(p.metapath) && !excluded.has(p.metapath))
        .map((p) => ({ p, imp: (model.weights[mIndex.get(p.metapath)!] * p.weight) / (1 + totals.get(p.metapath)!) }))
        .sort((u, v) => Math.abs(v.imp) - Math.abs(u.imp))
        .slice(0, PATHS_PER_PAIR);
      scored.forEach(({ p, imp }, n) =>
        interpretivePaths.push({ id: `${key}#${n}`, pair: [a, b], nodes: p.nodes, relations: p.relations, metapath: p.metapath, importance: imp }),
      );
    }
  rows.sort((u, v) => v.score - u.score);
  rows.forEach((r, i) => (r.rank = i + 1));
  return { predictions: rows, interpretivePaths };
}
