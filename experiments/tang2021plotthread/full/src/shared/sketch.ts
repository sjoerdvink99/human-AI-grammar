// human modify (process 1): reshape the lines inside a selected region so they follow a sketched path.
import type { Layout, Point, Region, SketchReshape } from './types.ts';
import { COL, computeMetrics } from './optimizer.ts';

const xAt = (t: number) => t * COL;

export function normRegion(r: Region): Region {
  return { x0: Math.min(r.x0, r.x1), x1: Math.max(r.x0, r.x1), y0: Math.min(r.y0, r.y1), y1: Math.max(r.y0, r.y1) };
}

/** Characters with at least one point inside the region (the lines the designer selected). */
export function charactersInRegion(layout: Layout, region: Region): string[] {
  const r = normRegion(region);
  return Object.keys(layout.y).filter((c) =>
    layout.y[c].some((v, t) => v != null && xAt(t) >= r.x0 - 20 && xAt(t) <= r.x1 + 20 && v >= r.y0 && v <= r.y1),
  );
}

function pathYAt(path: Point[], x: number): number | null {
  const pts = [...path].sort((a, b) => a.x - b.x);
  if (pts.length === 0 || x < pts[0].x || x > pts[pts.length - 1].x) return null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (x >= a.x && x <= b.x) {
      const f = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
      return a.y + f * (b.y - a.y);
    }
  }
  return pts[pts.length - 1].y;
}

export function applyReshapes(
  y0: Record<string, (number | null)[]>,
  T: number,
  reshapes: SketchReshape[],
): Record<string, (number | null)[]> {
  const y: Record<string, (number | null)[]> = {};
  for (const c of Object.keys(y0)) y[c] = [...y0[c]];
  for (const rs of reshapes) {
    const r = normRegion(rs.region);
    for (let t = 0; t < T; t++) {
      const x = xAt(t);
      if (x < r.x0 - 20 || x > r.x1 + 20) continue;
      const py = pathYAt(rs.path, x);
      if (py == null) continue;
      const present = rs.characters.filter((c) => y[c]?.[t] != null);
      if (!present.length) continue;
      const mean = present.reduce((a, c) => a + y[c][t]!, 0) / present.length;
      const shift = py - mean;
      for (const c of present) y[c][t] = Math.round((y[c][t]! + shift) * 10) / 10;
    }
  }
  return y;
}

/** Return a new layout with one more reshape applied (user_layout_1 -> user_layout_2). */
export function reshapeLayout(layout: Layout, reshape: SketchReshape): Layout {
  const y = applyReshapes(layout.y, layout.T, [reshape]);
  return { ...layout, reshapes: [...layout.reshapes, reshape], y, metrics: computeMetrics(y, layout.T) };
}
