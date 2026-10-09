// Deterministic geometry used by tool steps on both client and server.
import type { RoomSpec, Vec2 } from './types.ts';

export const normDeg = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

/** Half extents of a rotated rectangle's axis-aligned bounding box. */
export function halfExtents(w: number, d: number, rotationDeg: number): { hx: number; hz: number } {
  const r = (rotationDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { hx: (w * c + d * s) / 2, hz: (w * s + d * c) / 2 };
}

/** Clamp a footprint centre so the rectangle stays inside the room. */
export function clampToRoom(p: Vec2, w: number, d: number, rotationDeg: number, room: Pick<RoomSpec, 'width' | 'depth'>): Vec2 {
  const { hx, hz } = halfExtents(w, d, rotationDeg);
  const mx = Math.max(0, room.width / 2 - hx);
  const mz = Math.max(0, room.depth / 2 - hz);
  return { x: Math.min(mx, Math.max(-mx, p.x)), z: Math.min(mz, Math.max(-mz, p.z)) };
}

/**
 * tool translate (process 5): normalize a freehand stroke to an oriented rectangle.
 * Uses the principal axis of the stroke points, snapped to the room axes when within 12 degrees.
 */
export function normalizeStroke(points: Vec2[]): { x: number; z: number; w: number; d: number; rotation: number } | null {
  if (points.length < 3) return null;
  const n = points.length;
  const cx = points.reduce((s, p) => s + p.x, 0) / n;
  const cz = points.reduce((s, p) => s + p.z, 0) / n;
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of points) { const dx = p.x - cx, dz = p.z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  let angle = 0.5 * Math.atan2(2 * sxz, sxx - szz); // principal axis angle from +x towards +z
  let deg = (angle * 180) / Math.PI;
  const snapped = Math.round(deg / 90) * 90;
  if (Math.abs(deg - snapped) < 12) deg = snapped;
  angle = (deg * Math.PI) / 180;
  const ux = { x: Math.cos(angle), z: Math.sin(angle) };
  const uz = { x: -Math.sin(angle), z: Math.cos(angle) };
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const p of points) {
    const dx = p.x - cx, dz = p.z - cz;
    const u = dx * ux.x + dz * ux.z, v = dx * uz.x + dz * uz.z;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  const w = maxU - minU, d = maxV - minV;
  if (w < 0.15 || d < 0.15) return null;
  const mu = (minU + maxU) / 2, mv = (minV + maxV) / 2;
  // three.js rotation.y = θ maps local +x to (cos θ, -sin θ); our axis angle is measured towards +z, so negate.
  return {
    x: cx + mu * ux.x + mv * uz.x,
    z: cz + mu * ux.z + mv * uz.z,
    w, d,
    rotation: normDeg(-deg),
  };
}

/** Default orientation for an object placed at p: back to the nearest wall when close to one. */
export function orientationAt(p: Vec2, room: Pick<RoomSpec, 'width' | 'depth'>): number {
  const dists = [
    { rot: 0, d: p.z + room.depth / 2 },   // north wall
    { rot: 180, d: room.depth / 2 - p.z }, // south wall
    { rot: 90, d: p.x + room.width / 2 },  // west wall
    { rot: 270, d: room.width / 2 - p.x }, // east wall
  ].sort((a, b) => a.d - b.d);
  return dists[0].d < 1.2 ? dists[0].rot : 0;
}
