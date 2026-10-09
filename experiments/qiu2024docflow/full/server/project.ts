// process 7: [tool_4 translate] document_embeddings → map_layout (UMAP, seeded; PCA for tiny sets)
import { UMAP } from 'umap-js';
import { getEmbeddingSet } from './embeddings.js';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function pca2(data: number[][]): [number, number][] {
  const n = data.length, d = data[0].length;
  const mean = new Array(d).fill(0);
  data.forEach((r) => r.forEach((v, i) => (mean[i] += v / n)));
  const X = data.map((r) => r.map((v, i) => v - mean[i]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 60; it++) {
      const xv = X.map((r) => r.reduce((s, x, i) => s + x * v[i], 0));
      const w = new Array(d).fill(0);
      X.forEach((r, j) => r.forEach((x, i) => (w[i] += x * xv[j])));
      for (const p of comps) {
        const pr = w.reduce((s, x, i) => s + x * p[i], 0);
        for (let i = 0; i < d; i++) w[i] -= pr * p[i];
      }
      const nn = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      v = w.map((x) => x / nn);
    }
    comps.push(v);
  }
  return X.map((r) => [r.reduce((s, x, i) => s + x * comps[0][i], 0), r.reduce((s, x, i) => s + x * comps[1][i], 0)]);
}

export function project(embeddingId: string, docIds: string[]): Record<string, [number, number]> {
  const set = getEmbeddingSet(embeddingId)!;
  const ids = docIds.filter((id) => set.vectors.has(id));
  if (!ids.length) return {};
  const data = ids.map((id) => Array.from(set.vectors.get(id)!));
  let pts: [number, number][];
  if (ids.length < 12) pts = pca2(data);
  else {
    const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(15, ids.length - 1), minDist: 0.1, random: seeded(7) });
    pts = umap.fit(data) as [number, number][];
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const layout: Record<string, [number, number]> = {};
  ids.forEach((id, i) => (layout[id] = [(pts[i][0] - x0) / (x1 - x0 || 1), (pts[i][1] - y0) / (y1 - y0 || 1)]));
  return layout;
}
