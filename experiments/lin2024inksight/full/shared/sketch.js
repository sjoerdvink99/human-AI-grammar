// tool_1 — sketch interpretation and data selection module.
// Deterministic; shared by the browser (public/cell.js) and the tests.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function pathLength(points) {
  let L = 0;
  for (let i = 1; i < points.length; i++) L += dist(points[i - 1], points[i]);
  return L;
}

export function bbox(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** A stroke is a "click" rather than a sketch when it barely moves. */
export function isClick(points) {
  if (points.length < 2) return true;
  const b = bbox(points);
  return Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 6;
}

/**
 * [tool_1 assign] sketch_1 -> sketch_type_1
 * Returns 'closed' when the stroke ends near where it started (a lasso / circle),
 * otherwise 'open' (a line, underline, or trend stroke).
 */
export function classifySketch(points) {
  if (points.length < 3) return 'open';
  const b = bbox(points);
  const diag = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  const gap = dist(points[0], points[points.length - 1]);
  const L = pathLength(points);
  const enclosesArea = Math.min(b.x1 - b.x0, b.y1 - b.y0) > 8;
  const closed = enclosesArea && L > 1.6 * diag && gap < Math.max(25, 0.25 * diag);
  return closed ? 'closed' : 'open';
}

export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

export function distToPolyline(p, points) {
  if (points.length === 1) return dist(p, points[0]);
  let d = Infinity;
  for (let i = 1; i < points.length; i++) d = Math.min(d, distToSegment(p, points[i - 1], points[i]));
  return d;
}

function densify(points, step = 3) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

function rectSamples(m) {
  const xs = [m.x + 1, m.x + m.w / 2, m.x + m.w - 1];
  const ys = [m.y + 1, m.y + Math.min(8, m.h / 2), m.y + m.h / 2, m.y + m.h - 1];
  const out = [];
  for (const x of xs) for (const y of ys) out.push([x, y]);
  return out;
}

/**
 * [tool_1 select] chart_spec_1 + sketch_1 + sketch_type_1 -> data_subset_1
 * `marks` is the geometry of the rendered chart (see public/chart.js):
 *   bar:   {i, kind:'bar', x, y, w, h}
 *   point: {i, kind:'point', cx, cy, series}
 * Returns the selected rows (each a copy with `_i`, its index into spec.data).
 */
export function selectData(spec, marks, points, sketchType) {
  const picked = new Set();
  if (sketchType === 'closed') {
    for (const m of marks) {
      const samples = m.kind === 'bar' ? rectSamples(m) : [[m.cx, m.cy]];
      if (samples.some((s) => pointInPolygon(s, points))) picked.add(m.i);
    }
  } else if (spec.mark === 'line') {
    // An open stroke along a line chart marks an x-range of the series it follows.
    const b = bbox(points);
    const inRange = marks.filter((m) => m.cx >= b.x0 - 6 && m.cx <= b.x1 + 6);
    const bySeries = new Map();
    for (const m of inRange) {
      if (!bySeries.has(m.series)) bySeries.set(m.series, []);
      bySeries.get(m.series).push(m);
    }
    let best = null;
    let bestD = Infinity;
    for (const [s, ms] of bySeries) {
      const d = ms.reduce((acc, m) => acc + distToPolyline([m.cx, m.cy], points), 0) / ms.length;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best !== null && bestD < 60) for (const m of bySeries.get(best)) picked.add(m.i);
  } else {
    const dense = densify(points);
    for (const m of marks) {
      if (m.kind === 'bar') {
        const hit = dense.some(([x, y]) => x >= m.x - 3 && x <= m.x + m.w + 3 && y >= m.y - 3 && y <= m.y + m.h + 3);
        if (hit) picked.add(m.i);
      } else if (distToPolyline([m.cx, m.cy], points) <= 10) picked.add(m.i);
    }
  }
  return [...picked].sort((a, b) => a - b).map((i) => ({ ...spec.data[i], _i: i }));
}
