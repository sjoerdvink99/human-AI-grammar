import type { Pt, SketchType } from '../types';

export function pathLength(points: Pt[]): number {
  let L = 0;
  for (let i = 1; i < points.length; i++) L += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return L;
}

export function bbox(points: Pt[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * Process 1 — [tool_1 assign]: sketch_1 → sketch_type_1.
 * - point: a tap, dot or tiny scribble
 * - region: a closed stroke (circle, lasso) — the start lies close to the end
 * - line: an open stroke (underline, trend line, arrow)
 */
export function classifySketch(points: Pt[]): SketchType {
  if (points.length < 2) return 'point';
  const b = bbox(points);
  const size = Math.max(b.w, b.h);
  if (size < 14) return 'point';
  const L = pathLength(points);
  const first = points[0];
  const last = points[points.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y);
  const closed = gap < Math.max(30, 0.3 * size) && L > 2.2 * size;
  return closed ? 'region' : 'line';
}
