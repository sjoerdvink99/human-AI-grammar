import type { HeadPose, Vec3 } from "./types.ts";

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: Vec3, b: Vec3, p: number): Vec3 => [
  a[0] + (b[0] - a[0]) * p,
  a[1] + (b[1] - a[1]) * p,
  a[2] + (b[2] - a[2]) * p,
];

/** Camera intrinsics shared by renderer, depth sampler and 3D unprojection. */
export const CAMERA = { width: 640, height: 360, hfov: (70 * Math.PI) / 180 };
export const FX = CAMERA.width / 2 / Math.tan(CAMERA.hfov / 2);

export function cameraBasis(head: HeadPose) {
  const { yaw, pitch } = head;
  const f: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  const r: Vec3 = [Math.cos(yaw), 0, Math.sin(yaw)];
  const u = cross(r, f);
  return { f, r, u };
}

/** world → camera coordinates (x right, y up, z forward) */
export function toCamera(head: HeadPose, p: Vec3): Vec3 {
  const { f, r, u } = cameraBasis(head);
  const d = sub(p, head.position);
  return [dot(d, r), dot(d, u), dot(d, f)];
}

export function projectCam(c: Vec3): [number, number] {
  return [CAMERA.width / 2 + (FX * c[0]) / c[2], CAMERA.height / 2 - (FX * c[1]) / c[2]];
}

/** pixel (normalised u,v) → world-space ray direction */
export function pixelRay(head: HeadPose, u: number, v: number): Vec3 {
  const { f, r, u: up } = cameraBasis(head);
  const x = (u * CAMERA.width - CAMERA.width / 2) / FX;
  const y = -(v * CAMERA.height - CAMERA.height / 2) / FX;
  return norm(add(add(f, scale(r, x)), scale(up, y)));
}

export interface Box {
  min: Vec3;
  max: Vec3;
  color: string;
  name: string;
}

/** Slab ray/AABB intersection; returns distance or -1. */
export function rayBox(o: Vec3, d: Vec3, b: Box): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < b.min[i] || o[i] > b.max[i]) return -1;
    } else {
      let t1 = (b.min[i] - o[i]) / d[i];
      let t2 = (b.max[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
  }
  if (tmax < 0) return -1;
  return tmin > 0 ? tmin : tmax;
}

/** Seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
