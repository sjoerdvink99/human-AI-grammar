import type { ChartSpec, DataSubset, MarkGeom, Pt, SketchType } from '../types';
import { bbox } from './classifySketch';
import { computeLayout, seriesKey } from './layout';

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToMark(p: Pt, m: MarkGeom): number {
  const dx = p.x < m.x0 ? m.x0 - p.x : p.x > m.x1 ? p.x - m.x1 : 0;
  const dy = p.y < m.y0 ? m.y0 - p.y : p.y > m.y1 ? p.y - m.y1 : 0;
  return Math.hypot(dx, dy);
}

/** stroke y at a given x (linear interpolation over the stroke's points sorted by x) */
function strokeYAt(points: Pt[], x: number): number {
  const s = [...points].sort((a, b) => a.x - b.x);
  if (x <= s[0].x) return s[0].y;
  for (let i = 1; i < s.length; i++) {
    if (x <= s[i].x) {
      const t = (x - s[i - 1].x) / (s[i].x - s[i - 1].x || 1);
      return s[i - 1].y + t * (s[i].y - s[i - 1].y);
    }
  }
  return s[s.length - 1].y;
}

/**
 * Process 1 — [tool_1 select]: chart_spec_1 + sketch_1 + sketch_type_1 → data_subset_1.
 * Hit-tests the sketch (in plot pixel coordinates) against the chart's marks.
 */
export function selectSubset(spec: ChartSpec, points: Pt[], type: SketchType, width?: number, height?: number): DataSubset {
  const layout = computeLayout(spec, width, height);
  const marks = layout.marks;
  let indices: number[] = [];

  if (type === 'point') {
    const c = points.reduce((a, p) => ({ x: a.x + p.x / points.length, y: a.y + p.y / points.length }), { x: 0, y: 0 });
    let best: MarkGeom | null = null;
    let bestD = Infinity;
    for (const m of marks) {
      const d = distToMark(c, m);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    if (best && bestD <= 40) indices = [best.index];
  } else if (type === 'region') {
    indices = marks
      .filter((m) => {
        if (pointInPolygon({ x: m.cx, y: m.cy }, points)) return true;
        if (spec.mark === 'bar') return pointInPolygon({ x: m.cx, y: (m.y0 + m.y1) / 2 }, points);
        return false;
      })
      .map((m) => m.index);
  } else {
    const b = bbox(points);
    const pad = spec.mark === 'bar' ? layout.bandwidth / 2 : 6;
    let inRange = marks.filter((m) => m.cx >= b.x0 - pad && m.cx <= b.x1 + pad);
    if (spec.color && spec.mark === 'line') {
      // a line over a multi-series chart refers to the series it follows most closely
      const bySeries = new Map<string, MarkGeom[]>();
      for (const m of inRange) {
        const k = seriesKey(spec, spec.data[m.index]);
        bySeries.set(k, [...(bySeries.get(k) ?? []), m]);
      }
      let bestKey = '';
      let bestErr = Infinity;
      for (const [k, ms] of bySeries) {
        const err = ms.reduce((a, m) => a + Math.abs(strokeYAt(points, m.cx) - m.cy), 0) / ms.length;
        if (err < bestErr) {
          bestErr = err;
          bestKey = k;
        }
      }
      inRange = bySeries.get(bestKey) ?? [];
    }
    indices = inRange.map((m) => m.index);
  }

  // keep x order
  indices.sort((a, b) => marks[a].cx - marks[b].cx || a - b);
  return { indices, rows: indices.map((i) => spec.data[i]) };
}
