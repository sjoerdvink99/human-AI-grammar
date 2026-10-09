/** Process 9/11/12 tools: tool_3 translate (PCA) r28* -> r29, tool_1 modify r29 -> r30, spacing r34 -> r30_3. */
import type { Layout } from '../../shared/types';

/** tool_3 translate: project vectors to 2-D with PCA (deterministic power iteration). */
export function pca2d(vectors: number[][]): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const d = vectors[0].length;
  const mean = new Array(d).fill(0);
  for (const v of vectors) for (let j = 0; j < d; j++) mean[j] += v[j] / n;
  const X = vectors.map((v) => v.map((x, j) => x - mean[j]));
  const cov = Array.from({ length: d }, () => new Array(d).fill(0));
  for (const row of X) for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) cov[a][b] += (row[a] * row[b]) / (n - 1);
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, j) => 1 + ((j * 7 + c * 3) % 5) / 10);
    for (let it = 0; it < 200; it++) {
      const w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const p of comps) { const dot = w.reduce((s, x, j) => s + x * p[j], 0); for (let j = 0; j < d; j++) w[j] -= dot * p[j]; }
      const norm = Math.hypot(...w) || 1;
      v = w.map((x) => x / norm);
    }
    comps.push(v);
  }
  return X.map((row) => [comps[0].reduce((s, x, j) => s + x * row[j], 0), comps[1].reduce((s, x, j) => s + x * row[j], 0)]);
}

/** tool_1 modify: normalize projection into [0.08, 0.92]^2 and reduce overlap. */
export function normalizeLayout(ids: string[], points: [number, number][], spacing = 1): Layout {
  if (!ids.length) return {};
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = maxX - minX || 1, sy = maxY - minY || 1;
  const layout: Layout = {};
  ids.forEach((id, i) => {
    layout[id] = ids.length === 1 ? { x: 0.5, y: 0.5 } : {
      x: 0.08 + 0.84 * ((points[i][0] - minX) / sx),
      y: 0.08 + 0.84 * ((points[i][1] - minY) / sy),
    };
  });
  return spreadLayout(layout, spacing);
}

/** tool_1 modify with r34: push items apart until they are at least `spacing * 0.13` apart. */
export function spreadLayout(layout: Layout, spacing: number): Layout {
  const ids = Object.keys(layout);
  const pos = ids.map((id) => ({ ...layout[id] }));
  const minD = 0.13 * spacing;
  for (let it = 0; it < 120; it++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
      let dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y;
      let dist = Math.hypot(dx, dy);
      if (dist < minD) {
        if (dist < 1e-6) { dist = 1e-4; dx = Math.cos(i + j + 1) * dist; dy = Math.sin(i + j + 1) * dist; }
        const push = (minD - Math.min(dist, minD)) / 2;
        const ux = dx / dist, uy = dy / dist;
        pos[i].x -= ux * push; pos[i].y -= uy * push;
        pos[j].x += ux * push; pos[j].y += uy * push;
        moved = true;
      }
    }
    for (const p of pos) { p.x = Math.min(0.96, Math.max(0.04, p.x)); p.y = Math.min(0.96, Math.max(0.04, p.y)); }
    if (!moved) break;
  }
  return Object.fromEntries(ids.map((id, i) => [id, pos[i]]));
}
