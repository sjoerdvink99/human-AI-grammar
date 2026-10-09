// tool_2 extract: gaze_samples_1* → rois_1*.
// Dispersion-threshold fixation detection (I-DT), then greedy spatial clustering of fixations.

import type { GazeSample, Roi } from '../types';

export interface Fixation {
  x: number;
  y: number;
  start: number;
  duration: number;
}

export function detectFixations(samples: GazeSample[], maxDispersion = 0.06, minDurationMs = 100): Fixation[] {
  const pts = samples.filter((s) => s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1);
  const out: Fixation[] = [];
  let i = 0;
  const dispersion = (a: number, b: number) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = a; k <= b; k++) {
      x0 = Math.min(x0, pts[k].x); x1 = Math.max(x1, pts[k].x);
      y0 = Math.min(y0, pts[k].y); y1 = Math.max(y1, pts[k].y);
    }
    return x1 - x0 + (y1 - y0);
  };
  while (i < pts.length) {
    let j = i;
    while (j + 1 < pts.length && pts[j + 1].t - pts[i].t < minDurationMs) j++;
    if (j + 1 >= pts.length && pts[j].t - pts[i].t < minDurationMs) break;
    if (dispersion(i, j) <= maxDispersion) {
      while (j + 1 < pts.length && dispersion(i, j + 1) <= maxDispersion) j++;
      let sx = 0, sy = 0;
      for (let k = i; k <= j; k++) { sx += pts[k].x; sy += pts[k].y; }
      const n = j - i + 1;
      const end = j + 1 < pts.length ? pts[j + 1].t : pts[j].t;
      out.push({ x: sx / n, y: sy / n, start: pts[i].t, duration: end - pts[i].t });
      i = j + 1;
    } else {
      i++;
    }
  }
  return out;
}

export function extractRois(samples: GazeSample[], opts: { radius?: number; maxRois?: number; minShare?: number } = {}): Roi[] {
  const { radius = 0.12, maxRois = 5, minShare = 0.05 } = opts;
  const fixations = detectFixations(samples);
  const clusters: Fixation[][] = [];
  for (const f of [...fixations].sort((a, b) => b.duration - a.duration)) {
    let best: Fixation[] | undefined;
    let bestD = Infinity;
    for (const c of clusters) {
      const w = c.reduce((a, g) => a + g.duration, 0);
      const cx = c.reduce((a, g) => a + g.x * g.duration, 0) / w;
      const cy = c.reduce((a, g) => a + g.y * g.duration, 0) / w;
      const d = Math.hypot(cx - f.x, cy - f.y);
      if (d < radius && d < bestD) { best = c; bestD = d; }
    }
    if (best) best.push(f); else clusters.push([f]);
  }
  const total = fixations.reduce((a, f) => a + f.duration, 0) || 1;
  const pad = 0.03;
  return clusters
    .map((c) => {
      const dwell = c.reduce((a, f) => a + f.duration, 0);
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      return {
        id: 0,
        box: {
          x0: clamp(Math.min(...c.map((f) => f.x)) - pad),
          y0: clamp(Math.min(...c.map((f) => f.y)) - pad),
          x1: clamp(Math.max(...c.map((f) => f.x)) + pad),
          y1: clamp(Math.max(...c.map((f) => f.y)) + pad),
        },
        centroid: {
          x: c.reduce((a, f) => a + f.x * f.duration, 0) / dwell,
          y: c.reduce((a, f) => a + f.y * f.duration, 0) / dwell,
        },
        dwellMs: Math.round(dwell),
        share: dwell / total,
        fixations: c.length,
      };
    })
    .filter((r) => r.share >= minShare)
    .sort((a, b) => b.dwellMs - a.dwellMs)
    .slice(0, maxRois)
    .map((r, i) => ({ ...r, id: i + 1 }));
}
