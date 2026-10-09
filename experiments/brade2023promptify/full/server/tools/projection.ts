/** tool_3 translate: PCA projection of embeddings to 2-D (power iteration with deflation). */
export function pca2d(vectors: number[][]): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const d = vectors[0].length;
  const mean = new Array(d).fill(0);
  for (const v of vectors) for (let j = 0; j < d; j++) mean[j] += v[j] / n;
  const X = vectors.map((v) => v.map((x, j) => x - mean[j]));

  const components: number[][] = [];
  for (let c = 0; c < 2; c++) {
    // deterministic start vector
    let w = Array.from({ length: d }, (_, j) => Math.sin(j * 12.9898 + c * 78.233));
    for (const p of components) {
      const proj = w.reduce((s, x, j) => s + x * p[j], 0);
      w = w.map((x, j) => x - proj * p[j]);
    }
    const n0 = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
    w = w.map((x) => x / n0);
    for (let it = 0; it < 100; it++) {
      const scores = X.map((row) => row.reduce((s, x, j) => s + x * w[j], 0));
      const next = new Array(d).fill(0);
      X.forEach((row, i) => row.forEach((x, j) => (next[j] += x * scores[i])));
      for (const p of components) {
        const proj = next.reduce((s, x, j) => s + x * p[j], 0);
        for (let j = 0; j < d; j++) next[j] -= proj * p[j];
      }
      const norm = Math.sqrt(next.reduce((s, x) => s + x * x, 0));
      if (norm < 1e-12) break;
      w = next.map((x) => x / norm);
    }
    components.push(w);
  }
  return X.map((row) => [0, 1].map((c) => row.reduce((s, x, j) => s + x * components[c][j], 0)) as [number, number]);
}

/** tool_1 modify: scale projected coordinates into canvas units, centred on the origin. */
export function scaleToCanvas(coords: [number, number][], spread: number): [number, number][] {
  if (coords.length === 0) return [];
  const maxAbs = Math.max(1e-9, ...coords.flatMap(([x, y]) => [Math.abs(x), Math.abs(y)]));
  return coords.map(([x, y]) => [(x / maxAbs) * spread, (y / maxAbs) * spread]);
}
