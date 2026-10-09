import { UMAP } from "umap-js";

/** tool_4 translate: r4 vectors -> r33 2-D positions. UMAP for >= 15 points, PCA otherwise. */
export function project2d(vectors: number[][]): [number, number][] {
  if (vectors.length === 0) return [];
  if (vectors.length >= 15) {
    let s = 7;
    const random = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(15, vectors.length - 1), minDist: 0.1, random });
    return umap.fit(vectors).map((p) => [p[0], p[1]] as [number, number]);
  }
  return pca2(vectors);
}

function pca2(vs: number[][]): [number, number][] {
  const d = vs[0].length;
  const m = new Array(d).fill(0);
  vs.forEach((v) => v.forEach((x, i) => (m[i] += x / vs.length)));
  const X = vs.map((v) => v.map((x, i) => x - m[i]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 100; it++) {
      const scores = X.map((x) => x.reduce((a, xi, i) => a + xi * w[i], 0));
      let nw = new Array(d).fill(0);
      X.forEach((x, r) => x.forEach((xi, i) => (nw[i] += xi * scores[r])));
      for (const p of comps) {
        const dot = nw.reduce((a, x, i) => a + x * p[i], 0);
        nw = nw.map((x, i) => x - dot * p[i]);
      }
      const norm = Math.hypot(...nw) || 1;
      w = nw.map((x) => x / norm);
    }
    comps.push(w);
  }
  return X.map((x) => [0, 1].map((c) => x.reduce((a, xi, i) => a + xi * comps[c][i], 0)) as [number, number]);
}
