// tool_2 — deterministic image-processing tool: contour extraction, contour → sketch, and composition.
// Pure geometry here; canvas rendering in raster.ts.
import type { Point, Rect } from '../types';

const DIRS: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const dirIndex = (dx: number, dy: number) => DIRS.findIndex(([x, y]) => x === dx && y === dy);

/** tool_2 extract: Moore-neighbour boundary tracing of the largest-first foreground region of a binary mask. */
export function traceContour(mask: Uint8Array, w: number, h: number): Point[] {
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] > 0;
  let start = -1;
  for (let i = 0; i < w * h; i++) if (mask[i]) { start = i; break; }
  if (start < 0) return [];
  const s = { x: start % w, y: Math.floor(start / w) };
  const out: Point[] = [s];
  let cur = s;
  let b = 4; // backtrack is to the west (row-major scan)
  const startB = b;
  for (let iter = 0; iter < 4 * w * h; iter++) {
    let found = false;
    for (let i = 1; i <= 8; i++) {
      const d = (b + i) % 8;
      const nx = cur.x + DIRS[d][0], ny = cur.y + DIRS[d][1];
      if (fg(nx, ny)) {
        const pd = (b + i - 1) % 8;
        const bp = { x: cur.x + DIRS[pd][0], y: cur.y + DIRS[pd][1] };
        cur = { x: nx, y: ny };
        b = dirIndex(bp.x - cur.x, bp.y - cur.y);
        found = true;
        break;
      }
    }
    if (!found) return out; // isolated pixel
    if (cur.x === s.x && cur.y === s.y && (b === startB || out.length > 2)) break;
    out.push(cur);
  }
  return out;
}

function perpDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

/** Ramer–Douglas–Peucker simplification. */
export function simplify(points: Point[], eps: number): Point[] {
  if (points.length < 3) return points;
  let idx = 0, max = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], points[0], points[points.length - 1]);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, idx + 1), eps).slice(0, -1), ...simplify(points.slice(idx), eps)];
}

/** contour_region: indices of contour points inside a selection rectangle. */
export function selectContourRegion(contour: Point[], r: Rect): number[] {
  const x0 = Math.min(r.x, r.x + r.w), x1 = Math.max(r.x, r.x + r.w);
  const y0 = Math.min(r.y, r.y + r.h), y1 = Math.max(r.y, r.y + r.h);
  return contour.map((p, i) => (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 ? i : -1)).filter((i) => i >= 0);
}

/** Group selected indices into runs of consecutive contour points (wrapping around the closed contour). */
export function contourRuns(indices: number[], n: number): number[][] {
  if (indices.length === 0) return [];
  const set = new Set(indices);
  if (set.size === n) return [[...Array(n).keys(), 0]];
  // start each run at an index whose predecessor is not selected
  const runs: number[][] = [];
  for (const i of [...set].sort((a, b) => a - b)) {
    if (set.has((i - 1 + n) % n)) continue;
    const run = [i];
    let j = (i + 1) % n;
    while (set.has(j)) { run.push(j); j = (j + 1) % n; }
    runs.push(run);
  }
  return runs;
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** tool_2 translate: a polyline → several slightly jittered passes, like repeated pencil strokes. */
export function pencilPasses(points: Point[], passes = 3, jitter = 1.2, seed = 7): Point[][] {
  const r = rng(seed);
  return Array.from({ length: passes }, () => points.map((p) => ({ x: p.x + (r() - 0.5) * 2 * jitter, y: p.y + (r() - 0.5) * 2 * jitter })));
}

/** Fit a w×h image into a square canvas region centred on the canvas, at most `frac` of the side. */
export function fitObjectBox(w: number, h: number, canvas: number, frac = 0.42): Rect {
  const s = (canvas * frac) / Math.max(w, h);
  const bw = w * s, bh = h * s;
  return { x: (canvas - bw) / 2, y: (canvas - bh) / 2, w: bw, h: bh };
}
