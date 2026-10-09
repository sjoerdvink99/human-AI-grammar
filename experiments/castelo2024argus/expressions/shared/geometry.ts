// Camera geometry shared by the simulator (projection) and the spatial tools
// (unprojection of gaze rays and detections into world space).
import { FOCAL_PX, FRAME_HEIGHT, FRAME_WIDTH, type Pose, type Vec3 } from "./types.ts";

export const TABLE_Y = 0.85;

export function cameraBasis(pose: Pose) {
  const { yaw, pitch } = pose;
  const forward: Vec3 = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up = cross(forward, right);
  return { forward, right, up };
}

export function project(pose: Pose, p: Vec3): { u: number; v: number; z: number } | null {
  const { forward, right, up } = cameraBasis(pose);
  const d = sub(p, pose.position);
  const zc = dot(d, forward);
  if (zc < 0.05) return null;
  return {
    u: FRAME_WIDTH / 2 + (FOCAL_PX * dot(d, right)) / zc,
    v: FRAME_HEIGHT / 2 - (FOCAL_PX * dot(d, up)) / zc,
    z: zc,
  };
}

export function pixelRay(pose: Pose, u: number, v: number): Vec3 {
  const { forward, right, up } = cameraBasis(pose);
  const xr = (u - FRAME_WIDTH / 2) / FOCAL_PX;
  const yr = (FRAME_HEIGHT / 2 - v) / FOCAL_PX;
  return normalize(add(add(forward, scale(right, xr)), scale(up, yr)));
}

/** Intersect a ray with the horizontal plane y = h. */
export function rayPlaneY(origin: Vec3, dir: Vec3, h: number): Vec3 | null {
  if (Math.abs(dir[1]) < 1e-6) return null;
  const t = (h - origin[1]) / dir[1];
  if (t <= 0 || t > 10) return null;
  return add(origin, scale(dir, t));
}

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Equirectangular panorama mapping shared by the compositor and the player overlay. */
export interface PanoMapping { yawOrigin: number; elevTop: number; pxPerRad: number }

export function pixelToPano(pose: Pose, u: number, v: number, m: PanoMapping): [number, number] {
  const d = pixelRay(pose, u, v);
  const az = Math.atan2(d[0], d[2]);
  const el = Math.asin(Math.max(-1, Math.min(1, d[1])));
  return [(az - m.yawOrigin) * m.pxPerRad, (m.elevTop - el) * m.pxPerRad];
}
