import type { LocalTag, Point, Rect, TagWeight } from './types.ts';

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathLength(pts: Point[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** Point at arc-length fraction t (0..1) of a polyline, with its index. */
export function pointAt(pts: Point[], t: number): { p: Point; i: number } {
  if (pts.length < 2) return { p: pts[0] ?? { x: 0, y: 0 }, i: 0 };
  const target = pathLength(pts) * Math.max(0, Math.min(1, t));
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i]);
    if (acc + d >= target) {
      const f = d === 0 ? 0 : (target - acc) / d;
      return { p: { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f }, i };
    }
    acc += d;
  }
  return { p: pts[pts.length - 1], i: pts.length - 1 };
}

export interface PathSample { p: Point; t: number; i: number }

/** n evenly spaced samples. `skipStart` drops t=0 (used when the path starts at a source sketch). */
export function samplePath(pts: Point[], n: number, skipStart = false): PathSample[] {
  const out: PathSample[] = [];
  for (let k = 0; k < n; k++) {
    const t = skipStart ? (k + 1) / n : n === 1 ? 0.5 : k / (n - 1);
    const { p, i } = pointAt(pts, t);
    out.push({ p, t, i });
  }
  return out;
}

export const TAG_SIGMA = 220;

/** Normalized Gaussian proximity weights of local tags at a point (tool extract → tag_weights). */
export function tagWeightsAt(p: Point, tags: LocalTag[], sigma = TAG_SIGMA): TagWeight[] {
  if (!tags.length) return [];
  const raw = tags.map((t) => ({ tag: t.text, weight: Math.exp(-(dist(p, t) ** 2) / (2 * sigma * sigma)) }));
  // Merge duplicate tag texts.
  const merged = new Map<string, number>();
  for (const r of raw) merged.set(r.tag, (merged.get(r.tag) ?? 0) + r.weight);
  const total = [...merged.values()].reduce((a, b) => a + b, 0);
  if (total < 1e-6) {
    // Far from every tag: fall back to the nearest one.
    const nearest = tags.reduce((a, b) => (dist(p, a) < dist(p, b) ? a : b));
    return [{ tag: nearest.text, weight: 1 }];
  }
  const list = [...merged.entries()].map(([tag, w]) => ({ tag, weight: w / total })).filter((w) => w.weight >= 0.05);
  list.sort((a, b) => b.weight - a.weight);
  const top = list.slice(0, 4);
  const s = top.reduce((a, b) => a + b.weight, 0);
  return top.map((w) => ({ tag: w.tag, weight: w.weight / s }));
}

/** Local turning of the path around index i, 0 = straight/smooth, 1 = sharp zig-zag. */
export function angularityAt(pts: Point[], i: number, window = 6): number {
  const a = Math.max(1, i - window), b = Math.min(pts.length - 2, i + window);
  let turn = 0, count = 0, maxTurn = 0;
  for (let k = a; k <= b; k++) {
    const v1 = { x: pts[k].x - pts[k - 1].x, y: pts[k].y - pts[k - 1].y };
    const v2 = { x: pts[k + 1].x - pts[k].x, y: pts[k + 1].y - pts[k].y };
    const n1 = Math.hypot(v1.x, v1.y), n2 = Math.hypot(v2.x, v2.y);
    if (n1 < 0.5 || n2 < 0.5) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (n1 * n2))));
    turn += ang; count++; maxTurn = Math.max(maxTurn, ang);
  }
  if (!count) return 0;
  // Sharp corners dominate: blend mean turn with the max turn.
  return Math.max(0, Math.min(1, (turn / count) * 2 + maxTurn / Math.PI));
}

/** Simplify a freehand polyline by dropping points closer than `minDist`. */
export function thin(pts: Point[], minDist = 2): Point[] {
  const out: Point[] = [];
  for (const p of pts) if (!out.length || dist(out[out.length - 1], p) >= minDist) out.push(p);
  return out;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
export function bbox(pts: Point[]): Rect {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const inRect = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
export const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Fit a box with given aspect (w/h) inside rect, centered. */
export function fitInto(r: Rect, aspect: number): Rect {
  let w = r.w, h = r.w / aspect;
  if (h > r.h) { h = r.h; w = r.h * aspect; }
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

export function pointsToPath(pts: Point[]): string {
  if (!pts.length) return '';
  return 'M' + pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L');
}
