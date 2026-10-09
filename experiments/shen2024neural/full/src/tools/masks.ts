// Pure, deterministic tool steps on masks and geometry (unit-tested in masks.test.ts).
import type { Vec2 } from '../types';

export interface Mask {
  w: number;
  h: number;
  data: Uint8Array; // 1 = inside
}

export const emptyMask = (w: number, h: number): Mask => ({ w, h, data: new Uint8Array(w * h) });

export function maskArea(m: Mask): number {
  let n = 0;
  for (let i = 0; i < m.data.length; i++) n += m.data[i];
  return n;
}

export function intersectArea(a: Mask, b: Mask): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i++) n += a.data[i] & b.data[i];
  return n;
}

export function unionMasks(ms: Mask[], w: number, h: number): Mask {
  const out = emptyMask(w, h);
  for (const m of ms) for (let i = 0; i < out.data.length; i++) out.data[i] |= m.data[i];
  return out;
}

export function maskBBox(m: Mask): [number, number, number, number] | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (m.data[y * m.w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** Point-in-polygon rasterization (even-odd scanline). */
export function polygonMask(poly: Vec2[], w: number, h: number): Mask {
  const m = emptyMask(w, h);
  if (poly.length < 3) return m;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > yc !== yj > yc) xs.push(xi + ((yc - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5));
      const b = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) m.data[y * w + x] = 1;
    }
  }
  return m;
}

/** Monotone-chain convex hull. */
export function convexHull(pts: Vec2[]): Vec2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Dilate a mask by r pixels (square structuring element, separable). */
export function dilate(m: Mask, r: number): Mask {
  const { w, h } = m;
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let run = -1e9;
    for (let x = 0; x < w; x++) {
      if (m.data[y * w + x]) run = x;
      if (x - run <= r) tmp[y * w + x] = 1;
    }
    run = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (m.data[y * w + x]) run = x;
      if (run - x <= r) tmp[y * w + x] = 1;
    }
  }
  const out = emptyMask(w, h);
  for (let x = 0; x < w; x++) {
    let run = -1e9;
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) run = y;
      if (y - run <= r) out.data[y * w + x] = 1;
    }
    run = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (tmp[y * w + x]) run = y;
      if (run - y <= r) out.data[y * w + x] = 1;
    }
  }
  return out;
}

/** stroke_groups: union-find over strokes; two strokes connect when any of their points are within `eps`. */
export function groupConnected(strokes: Vec2[][], eps: number): number[][] {
  const parent = strokes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const near = (a: Vec2[], b: Vec2[]) => {
    for (const p of a) for (const q of b) if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= eps) return true;
    return false;
  };
  for (let i = 0; i < strokes.length; i++)
    for (let j = i + 1; j < strokes.length; j++) if (find(i) !== find(j) && near(strokes[i], strokes[j])) parent[find(i)] = find(j);
  const groups = new Map<number, number[]>();
  strokes.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  return [...groups.values()];
}

/** matched_segments: assign each segment to the stroke mask it overlaps most (fraction of segment area ≥ minFrac). */
export function matchSegmentsToMasks(segments: Mask[], strokeMasks: Mask[], minFrac = 0.25): number[] {
  return segments.map((s) => {
    const area = maskArea(s) || 1;
    let best = -1;
    let bestFrac = minFrac;
    strokeMasks.forEach((m, j) => {
      const f = intersectArea(s, m) / area;
      if (f > bestFrac) {
        bestFrac = f;
        best = j;
      }
    });
    return best;
  });
}

/** chosen_segments: indices of segments whose area is covered by the region at least `minCoverage`. */
export function coverageSelect(segments: Mask[], region: Mask, minCoverage = 0.5): number[] {
  const out: number[] = [];
  segments.forEach((s, i) => {
    const a = maskArea(s);
    if (a > 0 && intersectArea(s, region) / a >= minCoverage) out.push(i);
  });
  return out;
}

/** 1D k-means clustering of depth values; returns cluster index per value, clusters ordered near→far. */
export function kmeans1d(values: number[], k: number, iters = 50): number[] {
  if (!values.length) return [];
  const sorted = [...values].sort((a, b) => a - b);
  k = Math.max(1, Math.min(k, new Set(values).size));
  let centers = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)]);
  let assign = values.map(() => 0);
  for (let it = 0; it < iters; it++) {
    assign = values.map((v) => {
      let b = 0;
      for (let j = 1; j < k; j++) if (Math.abs(v - centers[j]) < Math.abs(v - centers[b])) b = j;
      return b;
    });
    const next = centers.map((c, j) => {
      const m = values.filter((_, i) => assign[i] === j);
      return m.length ? m.reduce((a, b) => a + b, 0) / m.length : c;
    });
    if (next.every((c, j) => Math.abs(c - centers[j]) < 1e-9)) break;
    centers = next;
  }
  const order = centers.map((c, j) => [c, j] as const).sort((a, b) => a[0] - b[0]).map(([, j]) => j);
  const rank = new Map(order.map((j, r) => [j, r]));
  return assign.map((a) => rank.get(a)!);
}

// ---- browser-only helpers ----

export function maskFromAlpha(c: HTMLCanvasElement, threshold = 16): Mask {
  const { width: w, height: h } = c;
  const d = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  const m = emptyMask(w, h);
  for (let i = 0; i < w * h; i++) m.data[i] = d[i * 4 + 3] > threshold ? 1 : 0;
  return m;
}

export function maskToDataUrl(m: Mask, rgba: [number, number, number, number] = [255, 255, 255, 255], bg: [number, number, number, number] = [0, 0, 0, 255]): string {
  const c = document.createElement('canvas');
  c.width = m.w;
  c.height = m.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(m.w, m.h);
  for (let i = 0; i < m.w * m.h; i++) img.data.set(m.data[i] ? rgba : bg, i * 4);
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}
