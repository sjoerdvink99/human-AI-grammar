/** Process 4 · [tool_5 translate]: r27 vectors → r28 2-D positions (PCA by power iteration). */
export function pca2d(vectors: number[][]): { x: number; y: number }[] {
  const n = vectors.length;
  if (n === 0) return [];
  const d = vectors[0].length;
  const mean = new Array(d).fill(0);
  for (const v of vectors) for (let i = 0; i < d; i++) mean[i] += v[i] / n;
  const X = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + c * 78.233));
    for (let it = 0; it < 60; it++) {
      const s = X.map((row) => row.reduce((a, x, i) => a + x * w[i], 0));
      const next = new Array(d).fill(0);
      X.forEach((row, r) => row.forEach((x, i) => (next[i] += x * s[r])));
      for (const p of comps) {
        const dot = next.reduce((a, x, i) => a + x * p[i], 0);
        for (let i = 0; i < d; i++) next[i] -= dot * p[i];
      }
      const norm = Math.sqrt(next.reduce((a, x) => a + x * x, 0)) || 1;
      w = next.map((x) => x / norm);
    }
    comps.push(w);
  }
  return X.map((row) => ({
    x: row.reduce((a, x, i) => a + x * comps[0][i], 0),
    y: row.reduce((a, x, i) => a + x * comps[1][i], 0),
  }));
}
