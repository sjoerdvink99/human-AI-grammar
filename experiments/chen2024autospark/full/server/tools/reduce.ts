// tool_3: dimensionality reduction (PCA, 2 components via power iteration with deflation).
export function pca2d(vectors: number[][]): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0.5, 0.5]];
  const d = vectors[0].length;
  const mean = Array.from({ length: d }, (_, j) => vectors.reduce((s, v) => s + v[j], 0) / n);
  const X = vectors.map((v) => v.map((x, j) => x - mean[j]));
  const cov = Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) => X.reduce((s, r) => s + r[a] * r[b], 0) / (n - 1)));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c * 7)); // deterministic start
    for (let it = 0; it < 200; it++) {
      const w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      v = w.map((x) => x / norm);
    }
    const lambda = v.reduce((s, x, i) => s + x * cov[i].reduce((t, y, j) => t + y * v[j], 0), 0);
    comps.push(v);
    for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) cov[a][b] -= lambda * v[a] * v[b];
  }
  const proj = X.map((r) => comps.map((c) => r.reduce((s, x, j) => s + x * c[j], 0)) as [number, number]);
  // normalise to [0.05, 0.95]
  const scale = (k: 0 | 1) => {
    const vals = proj.map((p) => p[k]);
    const lo = Math.min(...vals),
      hi = Math.max(...vals);
    return (x: number) => (hi - lo < 1e-9 ? 0.5 : 0.05 + (0.9 * (x - lo)) / (hi - lo));
  };
  const sx = scale(0),
    sy = scale(1);
  return proj.map(([x, y]) => [sx(x), sy(y)]);
}
