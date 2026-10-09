import type { Point, FloorPlan, Room } from './types';

export function pointInPolygon([x, y]: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point-in-polygon that treats points on the boundary as inside (with tolerance). */
export function pointInOrOnPolygon(p: Point, poly: Point[], eps = 1e-6): boolean {
  if (pointInPolygon(p, poly)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (distToSegment(p, poly[j], poly[i]) <= eps) return true;
  }
  return false;
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function polygonArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(s) / 2;
}

export function circlePolygon(c: Point, r: number, segments = 48): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return pts;
}

function signedArea(poly: Point[]): number {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return s / 2;
}

/** Sutherland–Hodgman: clip `subject` by a convex `clip` polygon. */
export function clipPolygon(subject: Point[], clip: Point[]): Point[] {
  const ccw = signedArea(clip) > 0;
  const inside = (p: Point, a: Point, b: Point) => {
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    return ccw ? cross >= 0 : cross <= 0;
  };
  const intersect = (p1: Point, p2: Point, a: Point, b: Point): Point => {
    const x1 = p1[0], y1 = p1[1], x2 = p2[0], y2 = p2[1];
    const x3 = a[0], y3 = a[1], x4 = b[0], y4 = b[1];
    const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (den === 0) return p2;
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
  };
  let output = subject.slice();
  for (let i = 0; i < clip.length && output.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    for (let k = 0; k < input.length; k++) {
      const cur = input[k];
      const prev = input[(k + input.length - 1) % input.length];
      const curIn = inside(cur, a, b);
      const prevIn = inside(prev, a, b);
      if (curIn) {
        if (!prevIn) output.push(intersect(prev, cur, a, b));
        output.push(cur);
      } else if (prevIn) {
        output.push(intersect(prev, cur, a, b));
      }
    }
  }
  return output;
}

export function isConvex(poly: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cross !== 0) {
      const s = Math.sign(cross);
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

export function roomAt(plan: FloorPlan, p: Point): Room | undefined {
  return plan.rooms.find((r) => pointInPolygon(p, r.polygon)) ?? plan.rooms.find((r) => pointInOrOnPolygon(p, r.polygon));
}

export function centroid(poly: Point[]): Point {
  const n = poly.length || 1;
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
}

/** Validate an uploaded r1. Throws with a readable message. */
export function validatePlan(input: unknown): FloorPlan {
  const p = input as FloorPlan;
  if (!p || typeof p !== 'object') throw new Error('Plan must be a JSON object');
  if (!(p.width > 0 && p.height > 0)) throw new Error('Plan needs positive width and height');
  if (!Array.isArray(p.rooms) || p.rooms.length === 0) throw new Error('Plan needs at least one room');
  const ids = new Set<string>();
  for (const r of p.rooms) {
    if (!r.id || !r.name) throw new Error('Every room needs id and name');
    if (ids.has(r.id)) throw new Error(`Duplicate room id ${r.id}`);
    ids.add(r.id);
    if (!Array.isArray(r.polygon) || r.polygon.length < 3) throw new Error(`Room ${r.id} needs a polygon of ≥3 points`);
    if (!isConvex(r.polygon)) throw new Error(`Room ${r.id} is not convex; split it into convex rooms`);
  }
  const doors = Array.isArray(p.doors) ? p.doors : [];
  for (const d of doors) {
    if (!d.rooms || !ids.has(d.rooms[0]) || !ids.has(d.rooms[1])) throw new Error(`Door ${d.id} refers to unknown rooms`);
  }
  return { name: p.name || 'Uploaded plan', width: p.width, height: p.height, rooms: p.rooms, doors };
}
