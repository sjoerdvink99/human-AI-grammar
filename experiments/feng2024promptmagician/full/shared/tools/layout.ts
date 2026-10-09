import { mulberry32 } from "./rng";

/**
 * [tool translate] joint_embeddings* -> image_layout
 * 2D PCA (power iteration, deflation) followed by a light overlap relaxation.
 * Output coordinates are in [0, 1].
 */
export function layout2D(vectors: number[][], minDist = 0.045): { x: number; y: number }[] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: 0.5, y: 0.5 }];
  const d = vectors[0].length;
  const mu = new Array(d).fill(0);
  for (const v of vectors) v.forEach((x, i) => (mu[i] += x / n));
  const X = vectors.map((v) => v.map((x, i) => x - mu[i]));
  // covariance
  const C = Array.from({ length: d }, () => new Array(d).fill(0));
  for (const r of X) for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) C[i][j] += (r[i] * r[j]) / n;
  const rng = mulberry32(42);
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, () => rng() - 0.5);
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = C.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      const nw = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      lambda = nw;
      v = w.map((x) => x / nw);
    }
    comps.push(v);
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) C[i][j] -= lambda * v[i] * v[j];
  }
  let pts = X.map((r) => ({
    x: r.reduce((s, x, i) => s + x * comps[0][i], 0),
    y: r.reduce((s, x, i) => s + x * comps[1][i], 0),
  }));
  pts = normalizeUnit(pts);
  // small deterministic jitter so identical vectors do not overlap exactly
  pts = pts.map((p) => ({ x: p.x + (rng() - 0.5) * 0.01, y: p.y + (rng() - 0.5) * 0.01 }));
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pts[j].x - pts[i].x;
        const dy = pts[j].y - pts[i].y;
        const dist = Math.hypot(dx, dy) || 1e-6;
        if (dist < minDist) {
          const push = (minDist - dist) / 2;
          const ux = dx / dist, uy = dy / dist;
          pts[i].x -= ux * push; pts[i].y -= uy * push;
          pts[j].x += ux * push; pts[j].y += uy * push;
          moved = true;
        }
      }
    if (!moved) break;
  }
  return normalizeUnit(pts);
}

function normalizeUnit(pts: { x: number; y: number }[]) {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.max(x1 - x0, y1 - y0) || 1;
  return pts.map((p) => ({ x: 0.05 + (0.9 * (p.x - x0)) / s, y: 0.05 + (0.9 * (p.y - y0)) / s }));
}
