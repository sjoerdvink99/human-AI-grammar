// tool_2 helpers that need server-side data (metapath summary, embedding projection, group selection).

import type { GeneFeature, InterpretivePath, ModelVersion } from "../shared/types.ts";

/** Process 3, [tool_2 translate] suspect_path → metapath_summary */
export function metapathSummary(mv: ModelVersion, metapath: string) {
  const idx = mv.trainedModel.metapaths.indexOf(metapath);
  const paths = mv.interpretivePaths.filter((p) => p.metapath === metapath);
  const scoreByPair = new Map(mv.predictions.map((p) => [`${p.geneA}|${p.geneB}`, p]));
  const topNovel = new Set(mv.predictions.filter((p) => !p.known).slice(0, 50).map((p) => `${p.geneA}|${p.geneB}`));
  const pairsInTop = new Set(paths.filter((p) => topNovel.has(p.pair.join("|"))).map((p) => p.pair.join("|")));
  const nodeFreq = new Map<string, number>();
  for (const p of paths) for (const n of p.nodes.slice(1, -1)) nodeFreq.set(n, (nodeFreq.get(n) ?? 0) + 1);
  const pairs = [...new Set(paths.map((p) => p.pair.join("|")))]
    .map((k) => scoreByPair.get(k)!)
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);
  return {
    metapath,
    weight: idx >= 0 ? mv.trainedModel.weights[idx] : 0,
    excluded: mv.trainedModel.excludedMetapaths.includes(metapath),
    weightRank: idx >= 0 ? [...mv.trainedModel.weights.slice(0, -1)].sort((a, b) => b - a).indexOf(mv.trainedModel.weights[idx]) + 1 : null,
    metapathCount: mv.trainedModel.metapaths.length,
    pathCount: paths.length,
    pairsInTop50: pairsInTop.size,
    meanImportance: paths.length ? paths.reduce((s, p) => s + p.importance, 0) / paths.length : 0,
    topIntermediates: [...nodeFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([node, count]) => ({ node, count })),
    topPairs: pairs.map((p) => ({ geneA: p.geneA, geneB: p.geneB, score: p.score, known: p.known, heldOut: p.heldOut })),
  };
}

/** Process 4, [tool_2 translate] gene_features* → embedding_view (2-D PCA via power iteration). */
export function embedding(features: GeneFeature[], mv: ModelVersion, topK = 100) {
  const X = features.map((f) => f.vector);
  const d = X[0].length;
  const mean = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, i) => (mean[i] += v / X.length)));
  const C = X.map((r) => r.map((v, i) => v - mean[i]));
  const components: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 200; it++) {
      const proj = C.map((r) => r.reduce((s, x, i) => s + x * v[i], 0));
      const nv = Array(d).fill(0);
      C.forEach((r, k) => r.forEach((x, i) => (nv[i] += x * proj[k])));
      for (const pc of components) {
        const dot = nv.reduce((s, x, i) => s + x * pc[i], 0);
        pc.forEach((x, i) => (nv[i] -= dot * x));
      }
      const norm = Math.hypot(...nv) || 1;
      v = nv.map((x) => x / norm);
    }
    components.push(v);
  }
  const novel = mv.predictions.filter((p) => !p.known).slice(0, topK);
  const count = new Map<string, number>();
  for (const p of novel) for (const g of [p.geneA, p.geneB]) count.set(g, (count.get(g) ?? 0) + 1);
  return features.map((f, k) => ({
    gene: f.gene,
    x: C[k].reduce((s, v, i) => s + v * components[0][i], 0),
    y: C[k].reduce((s, v, i) => s + v * components[1][i], 0),
    predictedPairs: count.get(f.gene) ?? 0,
  }));
}

/** Process 4, [tool_2 select] group_genes* → group_paths* + group_interpretation */
export function groupInterpretation(mv: ModelVersion, genes: string[], topK = 100) {
  const set = new Set(genes);
  const novel = mv.predictions.filter((p) => !p.known).slice(0, topK).filter((p) => set.has(p.geneA) || set.has(p.geneB));
  const pairKeys = new Set(novel.map((p) => `${p.geneA}|${p.geneB}`));
  const groupPaths: InterpretivePath[] = mv.interpretivePaths.filter((p) => pairKeys.has(p.pair.join("|")) && p.importance > 0);
  const metapathFreq = new Map<string, { count: number; importance: number }>();
  for (const p of groupPaths) {
    const m = metapathFreq.get(p.metapath) ?? { count: 0, importance: 0 };
    m.count++;
    m.importance += p.importance;
    metapathFreq.set(p.metapath, m);
  }
  const intermediates = new Map<string, number>();
  for (const p of groupPaths) for (const n of p.nodes.slice(1, -1)) intermediates.set(n, (intermediates.get(n) ?? 0) + p.importance);
  return {
    pairs: novel.map((p) => ({ geneA: p.geneA, geneB: p.geneB, score: p.score, heldOut: p.heldOut })),
    groupPaths: groupPaths.sort((a, b) => b.importance - a.importance).slice(0, 60),
    metapaths: [...metapathFreq.entries()].map(([metapath, v]) => ({ metapath, ...v })).sort((a, b) => b.importance - a.importance),
    sharedNodes: [...intermediates.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([node, weight]) => ({ node, weight })),
  };
}
