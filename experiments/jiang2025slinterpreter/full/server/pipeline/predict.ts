// [model_2 predict]: score every gene pair, rank partners per gene, and attach
// interpretive paths. Produces predictions_n (tabular) + interpretive_paths_n*.
import type { InterpretivePath, KG, PredictionRow, SLGraph } from '../../shared/types.ts';
import { makeScorer, type TrainedModel } from '../gnn/rgcn.ts';
import { pairKey, type Split } from './compose.ts';
import { PathExplainer } from './paths.ts';

export const TOP_K = 20;

export function predict(kg: KG, model: TrainedModel, sl: SLGraph, split: Split) {
  const score = makeScorer(model);
  const train = new Set(split.train.map((p) => pairKey(p.a, p.b)));
  const test = new Set(split.test.map((p) => pairKey(p.a, p.b)));
  const explainer = new PathExplainer(kg, model);
  const paths: Record<string, InterpretivePath[]> = {};
  const predictions: PredictionRow[] = [];
  for (const a of sl.genes) {
    const ranked = sl.genes
      .filter((b) => b !== a)
      .map((b) => ({ b, s: score(a, b) }))
      .sort((x, y) => y.s - x.s)
      .slice(0, TOP_K);
    ranked.forEach(({ b, s }, i) => {
      const k = pairKey(a, b);
      if (!paths[k]) paths[k] = explainer.explain(k.split('|')[0], k.split('|')[1]);
      const shared = sl.geneDiseases[a].filter((d) => sl.geneDiseases[b].includes(d));
      predictions.push({
        a,
        b,
        score: s,
        rank: i + 1,
        diseases: shared.length ? shared : Array.from(new Set([...sl.geneDiseases[a], ...sl.geneDiseases[b]])),
        status: train.has(k) ? 'train' : test.has(k) ? 'test' : 'novel',
        nPaths: paths[k].length,
      });
    });
  }
  return { predictions, paths, explainer };
}

/** Orient stored (unordered) paths so they start at `from`. */
export function orient(p: InterpretivePath, from: string): InterpretivePath {
  if (p.a === from) return p;
  return {
    ...p,
    a: p.b,
    b: p.a,
    nodes: p.nodes.slice().reverse(),
    relations: p.relations.slice().reverse(),
    edgeIds: p.edgeIds.slice().reverse(),
    directions: p.directions.slice().reverse().map((d) => (d === 1 ? -1 : 1)) as (1 | -1)[],
  };
}

/** 2D PCA projection of gene embeddings (for embedding_view). */
export function projectGenes(model: TrainedModel, genes: string[]): Record<string, [number, number]> {
  const H = model.hidden;
  const idx = new Map(model.nodeIds.map((id, i) => [id, i]));
  const X = genes.map((g) => model.embeddings.slice(idx.get(g)! * H, (idx.get(g)! + 1) * H));
  const mean = new Array(H).fill(0);
  for (const r of X) r.forEach((v, j) => (mean[j] += v / X.length));
  const C = X.map((r) => r.map((v, j) => v - mean[j]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: H }, (_, j) => Math.sin(j + 1 + c));
    for (let it = 0; it < 100; it++) {
      const Xv = C.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      const nv = new Array(H).fill(0);
      C.forEach((r, i) => r.forEach((x, j) => (nv[j] += x * Xv[i])));
      for (const p of comps) {
        const d = nv.reduce((s, x, j) => s + x * p[j], 0);
        nv.forEach((_, j) => (nv[j] -= d * p[j]));
      }
      const n = Math.hypot(...nv) || 1;
      v = nv.map((x) => x / n);
    }
    comps.push(v);
  }
  return Object.fromEntries(genes.map((g, i) => [g, comps.map((p) => C[i].reduce((s, x, j) => s + x * p[j], 0)) as [number, number]]));
}
