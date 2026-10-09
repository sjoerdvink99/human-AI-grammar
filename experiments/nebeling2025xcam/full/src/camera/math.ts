// Pure helpers (no DOM) shared by camera processes and unit tests.
import type { AxisLocks, Vec3 } from '../types';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Yaw/pitch (three.js YXZ convention, camera looks down -Z) that aim from `from` at `to`. */
export function aimAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** Shortest-path angle interpolation. */
export function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/**
 * Frame-rate independent exponential filter coefficient.
 * strength 0 → follows immediately; strength 1 → very slow.
 */
export function filterAlpha(strength: number, dt: number, fastRate = 60, slowRate = 1.2) {
  const rate = fastRate + (slowRate - fastRate) * clamp(strength, 0, 1);
  return 1 - Math.exp(-dt * rate);
}

/** Zero-out locked components of a manual move/rotate delta. */
export function applyLocks(
  move: Vec3 | undefined,
  rotate: { yaw: number; pitch: number; roll: number } | undefined,
  locks: AxisLocks,
) {
  return {
    move: move && { x: locks.x ? 0 : move.x, y: locks.y ? 0 : move.y, z: locks.z ? 0 : move.z },
    rotate: rotate && { yaw: locks.yaw ? 0 : rotate.yaw, pitch: locks.pitch ? 0 : rotate.pitch, roll: locks.roll ? 0 : rotate.roll },
  };
}

/** Camera-local move (x right, y up, z forward) → world delta for a given yaw (pitch ignored: dolly stays level). */
export function localMoveToWorld(move: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // forward = (-sin yaw, 0, -cos yaw); right = (cos yaw, 0, -sin yaw)
  return {
    x: move.x * c + move.z * -s,
    y: move.y,
    z: move.x * -s + move.z * -c,
  };
}

/** Distance needed so a sphere of `radius` fits a vertical fov (deg) with the given aspect. */
export function fitDistance(radius: number, fovDeg: number, aspect: number, margin = 1.15) {
  const vfov = (fovDeg * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const f = Math.min(vfov, hfov);
  return (radius * margin) / Math.sin(f / 2);
}

/** Smoothstep easing blended by `smoothing` (0 = linear, 1 = full ease in/out). */
export function ease(t: number, smoothing: number) {
  const s = t * t * (3 - 2 * t);
  return t + (s - t) * clamp(smoothing, 0, 1);
}
