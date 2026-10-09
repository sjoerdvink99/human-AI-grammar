// Deterministic tools: tool_2 match, tool_3 translate, tool_1 modify (layout), tool_4 assign.
import type { Point } from './types';

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/** Centre vectors on the collection mean so that cosine compares what distinguishes items. */
export function centre(vectors: number[][], mean?: number[]): { centred: number[][]; mean: number[] } {
  const d = vectors[0]?.length ?? 0;
  const m = mean ?? Array.from({ length: d }, (_, j) => vectors.reduce((s, v) => s + v[j], 0) / Math.max(1, vectors.length));
  return { centred: vectors.map((v) => v.map((x, j) => x - m[j])), mean: m };
}

/** tool_2 match: indices of the k corpus vectors most similar to the query. */
export function topKCosine(query: number[], corpus: number[][], k: number): { index: number; score: number }[] {
  const { centred, mean } = centre(corpus);
  const q = query.map((x, j) => x - mean[j]);
  return centred
    .map((v, index) => ({ index, score: cosine(q, v) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** tool_3 translate: PCA to 2-D by power iteration with deflation. */
export function pca2d(vectors: number[][]): Point[] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: 0, y: 0 }];
  const { centred } = centre(vectors);
  const d = centred[0].length;
  const cov: number[][] = Array.from({ length: d }, () => new Array(d).fill(0));
  for (const v of centred) for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) cov[i][j] += v[i] * v[j];
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let vec = Array.from({ length: d }, (_, i) => 1 / Math.sqrt(d) + (i === c ? 0.1 : 0));
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const next = cov.map((row) => row.reduce((s, x, j) => s + x * vec[j], 0));
      const norm = Math.sqrt(next.reduce((s, x) => s + x * x, 0));
      if (norm < 1e-12) break;
      lambda = norm;
      vec = next.map((x) => x / norm);
    }
    comps.push(vec);
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) cov[i][j] -= lambda * vec[i] * vec[j];
  }
  return centred.map((v) => ({
    x: v.reduce((s, x, j) => s + x * comps[0][j], 0),
    y: v.reduce((s, x, j) => s + x * comps[1][j], 0),
  }));
}

/**
 * tool_1 modify: projected_coordinates → image_layout.
 * Normalises into a width×height world and pushes overlapping thumbnails apart.
 */
export function layoutFromProjection(points: Point[], opts: { width: number; height: number; size: number }): Point[] {
  const { width, height, size } = opts;
  if (points.length === 0) return [];
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spanX = maxX - minX || 1, spanY = maxY - minY || 1;
  const pad = size;
  const out = points.map((p) => ({
    x: points.length === 1 ? width / 2 : pad + ((p.x - minX) / spanX) * (width - 2 * pad),
    y: points.length === 1 ? height / 2 : pad + ((p.y - minY) / spanY) * (height - 2 * pad),
  }));
  return removeOverlaps(out, size * 1.08);
}

export function removeOverlaps(points: Point[], minDist: number, iterations = 80): Point[] {
  const p = points.map((q) => ({ ...q }));
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        let dx = p[j].x - p[i].x, dy = p[j].y - p[i].y;
        let dist = Math.hypot(dx, dy);
        if (dist >= minDist) continue;
        if (dist < 1e-6) { dx = Math.cos(i + j); dy = Math.sin(i + j); dist = 1; }
        const push = (minDist - dist) / 2;
        const ux = dx / dist, uy = dy / dist;
        p[i].x -= ux * push; p[i].y -= uy * push;
        p[j].x += ux * push; p[j].y += uy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return p;
}

/** tool_1 modify (P12): scale_1 spreads or contracts the layout around its centroid. */
export function scaleLayout(points: Point[], scale: number, centre?: Point): Point[] {
  if (points.length === 0) return [];
  const cx = centre?.x ?? points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = centre?.y ?? points.reduce((s, p) => s + p.y, 0) / points.length;
  return points.map((p) => ({ x: cx + (p.x - cx) * scale, y: cy + (p.y - cy) * scale }));
}

function sqDist(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function kmeans(vectors: number[][], k: number, seed = 1): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const rand = mulberry32(seed);
  // k-means++ initialisation
  const centroids: number[][] = [vectors[Math.floor(rand() * n)].slice()];
  while (centroids.length < k) {
    const d = vectors.map((v) => Math.min(...centroids.map((c) => sqDist(v, c))));
    const total = d.reduce((s, x) => s + x, 0);
    if (total === 0) { centroids.push(vectors[centroids.length].slice()); continue; }
    let r = rand() * total, idx = 0;
    while (r > d[idx] && idx < n - 1) { r -= d[idx]; idx++; }
    centroids.push(vectors[idx].slice());
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < 100; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centroids.forEach((c, ci) => { const dd = sqDist(v, c); if (dd < bd) { bd = dd; best = ci; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = vectors.filter((_, i) => assign[i] === c);
      if (members.length) centroids[c] = members[0].map((_, j) => members.reduce((s, m) => s + m[j], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  return relabel(assign);
}

/** Make labels contiguous and ordered by first appearance. */
function relabel(assign: number[]): number[] {
  const map = new Map<number, number>();
  return assign.map((a) => { if (!map.has(a)) map.set(a, map.size); return map.get(a)!; });
}

export function silhouette(vectors: number[][], assign: number[]): number {
  const n = vectors.length;
  const k = new Set(assign).size;
  if (k < 2 || k >= n) return -1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const byCluster = new Map<number, number[]>();
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const arr = byCluster.get(assign[j]) ?? [];
      arr.push(Math.sqrt(sqDist(vectors[i], vectors[j])));
      byCluster.set(assign[j], arr);
    }
    const own = byCluster.get(assign[i]);
    if (!own || own.length === 0) continue; // singleton contributes 0
    const a = own.reduce((s, x) => s + x, 0) / own.length;
    let b = Infinity;
    for (const [c, ds] of byCluster) if (c !== assign[i]) b = Math.min(b, ds.reduce((s, x) => s + x, 0) / ds.length);
    total += (b - a) / Math.max(a, b);
  }
  return total / n;
}

/** tool_4 assign: k-means with k chosen by silhouette (2..6); fewer than 4 images form one cluster. */
export function kmeansAuto(vectors: number[][]): number[] {
  const n = vectors.length;
  if (n < 4) return new Array(n).fill(0);
  let best = new Array(n).fill(0), bestScore = -Infinity;
  for (let k = 2; k <= Math.min(6, n - 1); k++) {
    const a = kmeans(vectors, k, 7);
    const s = silhouette(vectors, a);
    if (s > bestScore) { bestScore = s; best = a; }
  }
  return best;
}

/** Convex hull (monotone chain) for drawing cluster regions. */
export function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
