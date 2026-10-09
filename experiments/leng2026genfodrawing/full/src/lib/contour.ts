// tool_2 extract / translate: object outline → selectable contour → sketch guidance strokes.
import type { Mask } from './segment.ts';
import type { Box, Point, Stroke } from '../types.ts';

/**
 * tool_2 extract: trace the outer boundary of a (cropped) mask with Moore-neighbour tracing.
 * Returns points normalized to the mask's own box (0..1), evenly resampled.
 */
export function extractContour(mask: Mask, samples = 160): Point[] {
  const { width: W, height: H, data } = mask;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && data[y * W + x] === 1;
  // Start: first object pixel in raster order.
  let start = -1;
  for (let i = 0; i < data.length; i++) if (data[i]) { start = i; break; }
  if (start < 0) return [];
  const sx = start % W, sy = (start / W) | 0;
  // 8 neighbours clockwise starting west.
  const dirs = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
  const pts: Point[] = [{ x: sx, y: sy }];
  let cx = sx, cy = sy;
  let back = 0; // direction index we came from (west)
  const maxSteps = W * H * 2;
  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (back + 1 + k) % 8;
      const nx = cx + dirs[d][0], ny = cy + dirs[d][1];
      if (at(nx, ny)) {
        back = (d + 4) % 8; // direction pointing back to previous pixel
        cx = nx; cy = ny;
        found = true;
        break;
      }
    }
    if (!found) break;
    if (cx === sx && cy === sy) break;
    pts.push({ x: cx, y: cy });
  }
  return resample(pts, samples).map((p) => ({ x: (p.x + 0.5) / W, y: (p.y + 0.5) / H }));
}

/** Evenly resample a closed polyline to n points. */
export function resample(pts: Point[], n: number): Point[] {
  if (pts.length < 2) return pts.slice();
  const closed = [...pts, pts[0]];
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < closed.length; i++) {
    const d = Math.hypot(closed[i].x - closed[i - 1].x, closed[i].y - closed[i - 1].y);
    seg.push(d);
    total += d;
  }
  const out: Point[] = [];
  const stepLen = total / n;
  let i = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const target = k * stepLen;
    while (i < seg.length - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
    const t = seg[i] ? (target - acc) / seg[i] : 0;
    out.push({ x: closed[i].x + (closed[i + 1].x - closed[i].x) * t, y: closed[i].y + (closed[i + 1].y - closed[i].y) * t });
  }
  return out;
}

/** Map object-local contour points into canvas-normalized coordinates using the object's layout box. */
export function contourToCanvas(contour: Point[], objectBox: Box): Point[] {
  return contour.map((p) => ({ x: objectBox.x + p.x * objectBox.w, y: objectBox.y + p.y * objectBox.h }));
}

/**
 * tool_2 translate: object_contour + contour_region → contour_sketch (strokes).
 * Contiguous runs of kept points (wrapping around the closed outline) become separate strokes.
 */
export function contourToStrokes(contour: Point[], region: boolean[], objectBox: Box, width = 3): Stroke[] {
  const n = contour.length;
  if (!n || !region.some(Boolean)) return [];
  const pts = contourToCanvas(contour, objectBox);
  if (region.every(Boolean)) return [{ points: [...pts, pts[0]], width, source: 'contour' }];
  // Rotate so we start at an unselected point; then split runs.
  const startIdx = region.findIndex((r) => !r);
  const strokes: Stroke[] = [];
  let run: Point[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (startIdx + k) % n;
    if (region[i]) run.push(pts[i]);
    else if (run.length) { if (run.length > 1) strokes.push({ points: run, width, source: 'contour' }); run = []; }
  }
  if (run.length > 1) strokes.push({ points: run, width, source: 'contour' });
  return strokes;
}
