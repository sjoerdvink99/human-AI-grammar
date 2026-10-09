import type { DetectedObject, Point, Referent } from './types.ts';

/**
 * [tool_2 select]: r3 points* + r5 objects* -> r7 referent.
 * The most recent point wins. A point inside one or more boxes selects the
 * smallest enclosing box; otherwise the object with the nearest centre within
 * `maxDistance` (normalised units) is chosen.
 */
export function selectReferent(points: Point[], objects: DetectedObject[], maxDistance = 0.25): Referent {
  const none: Referent = { objectId: null, label: null, pointIndex: null, distance: null, method: 'none' };
  if (points.length === 0 || objects.length === 0) return none;
  const pointIndex = points.reduce((best, p, i) => (p.t >= points[best].t ? i : best), 0);
  const p = points[pointIndex];

  const inside = objects
    .filter((o) => p.x >= o.box.x && p.x <= o.box.x + o.box.w && p.y >= o.box.y && p.y <= o.box.y + o.box.h)
    .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
  if (inside.length > 0) {
    const o = inside[0];
    return { objectId: o.id, label: o.label, pointIndex, distance: centreDistance(p, o), method: 'inside-box' };
  }
  let best: DetectedObject | null = null;
  let bestD = Infinity;
  for (const o of objects) {
    const d = centreDistance(p, o);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (!best || bestD > maxDistance) return { ...none, pointIndex };
  return { objectId: best.id, label: best.label, pointIndex, distance: bestD, method: 'nearest-centre' };
}

function centreDistance(p: Point, o: DetectedObject): number {
  const cx = o.box.x + o.box.w / 2;
  const cy = o.box.y + o.box.h / 2;
  return Math.hypot(p.x - cx, p.y - cy);
}

/** Clamp a model-produced box so it stays inside the frame. */
export function clampBox(b: { x: number; y: number; w: number; h: number }) {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const x = c(b.x);
  const y = c(b.y);
  return { x, y, w: Math.min(c(b.w), 1 - x), h: Math.min(c(b.h), 1 - y) };
}
