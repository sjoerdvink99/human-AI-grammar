/**
 * [tool translate] — layout: 2D similarity-based placement via classical (Torgerson) MDS.
 * Returns coordinates normalised to [0, 1].
 */
export function mdsLayout(dist: number[][]): { x: number; y: number }[] {
  const n = dist.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: 0.5, y: 0.5 }];
  if (n === 2) return [{ x: 0.25, y: 0.5 }, { x: 0.75, y: 0.5 }];

  // Double-centred squared distance matrix B = -1/2 J D² J
  const d2 = dist.map((row) => row.map((v) => v * v));
  const rowMean = d2.map((r) => r.reduce((a, b) => a + b, 0) / n);
  const total = rowMean.reduce((a, b) => a + b, 0) / n;
  const B = d2.map((r, i) => r.map((v, j) => -0.5 * (v - rowMean[i] - rowMean[j] + total)));

  const eig = topEigenvectors(B, 2);
  const coords = Array.from({ length: n }, (_, i) => ({
    x: eig[0].vec[i] * Math.sqrt(Math.max(eig[0].val, 1e-12)),
    y: eig[1].vec[i] * Math.sqrt(Math.max(eig[1].val, 1e-12)),
  }));
  return normalise(jitterDuplicates(coords));
}

function topEigenvectors(B: number[][], k: number): { val: number; vec: number[] }[] {
  const n = B.length;
  const out: { val: number; vec: number[] }[] = [];
  const M = B.map((r) => [...r]);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let e = 0; e < k; e++) {
    let v = Array.from({ length: n }, rand);
    let val = 0;
    for (let it = 0; it < 300; it++) {
      const w = M.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      const next = w.map((x) => x / norm);
      val = norm;
      const diff = next.reduce((s, x, i) => s + Math.abs(x - v[i]), 0);
      v = next;
      if (diff < 1e-9) break;
    }
    out.push({ val, vec: v });
    // deflate
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i][j] -= val * v[i] * v[j];
  }
  return out;
}

function jitterDuplicates(c: { x: number; y: number }[]) {
  const seen = new Map<string, number>();
  return c.map((p) => {
    const key = `${p.x.toFixed(6)},${p.y.toFixed(6)}`;
    const k = seen.get(key) ?? 0;
    seen.set(key, k + 1);
    if (k === 0) return p;
    const a = k * 2.399963;
    const r = 0.004 * Math.sqrt(k);
    return { x: p.x + r * Math.cos(a), y: p.y + r * Math.sin(a) };
  });
}

function normalise(c: { x: number; y: number }[]) {
  const xs = c.map((p) => p.x);
  const ys = c.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x1 - x0, y1 - y0) || 1;
  return c.map((p) => ({
    x: 0.5 + (p.x - (x0 + x1) / 2) / span,
    y: 0.5 + (p.y - (y0 + y1) / 2) / span,
  }));
}
