// Camera math shared by the offline pipeline, the localization service (tool_7) and the client.
import type { Pose, CameraPose, Vec3 } from './types.js';

export function basis(p: Pose): { f: Vec3; r: Vec3; u: Vec3 } {
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const f: Vec3 = [-Math.sin(p.yaw) * cp, sp, -Math.cos(p.yaw) * cp];
  const r: Vec3 = [Math.cos(p.yaw), 0, -Math.sin(p.yaw)];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
}

export function makeCamera(pose: Pose, width: number, height: number, hfovDeg = 70): CameraPose {
  const fx = width / 2 / Math.tan((hfovDeg * Math.PI) / 360);
  return { ...pose, fx, fy: fx, cx: width / 2, cy: height / 2, width, height };
}

/** Pixel → unit ray direction in world space; also returns the factor that converts ray length to z-depth. */
export function pixelRay(cam: CameraPose, px: number, py: number): { dir: Vec3; zPerT: number } {
  const { f, r, u } = basis(cam);
  const a = (px - cam.cx) / cam.fx, b = -(py - cam.cy) / cam.fy;
  const d: Vec3 = [f[0] + a * r[0] + b * u[0], f[1] + a * r[1] + b * u[1], f[2] + a * r[2] + b * u[2]];
  const n = Math.hypot(d[0], d[1], d[2]);
  return { dir: [d[0] / n, d[1] / n, d[2] / n], zPerT: 1 / n };
}

/** Back-project pixel with z-depth to world. */
export function unproject(cam: CameraPose, px: number, py: number, z: number): Vec3 {
  const { f, r, u } = basis(cam);
  const a = ((px - cam.cx) / cam.fx) * z, b = (-(py - cam.cy) / cam.fy) * z;
  const e = cam.position;
  return [e[0] + f[0] * z + r[0] * a + u[0] * b, e[1] + f[1] * z + r[1] * a + u[1] * b, e[2] + f[2] * z + r[2] * a + u[2] * b];
}

/** World → pixel; null when behind the camera. */
export function project(cam: CameraPose, p: Vec3): { x: number; y: number; z: number } | null {
  const { f, r, u } = basis(cam);
  const d = [p[0] - cam.position[0], p[1] - cam.position[1], p[2] - cam.position[2]];
  const z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
  if (z < 0.1) return null;
  const xc = d[0] * r[0] + d[1] * r[1] + d[2] * r[2];
  const yc = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
  return { x: cam.cx + (cam.fx * xc) / z, y: cam.cy - (cam.fy * yc) / z, z };
}

/**
 * Low-resolution point splat render (grayscale, 0..1, NaN where empty).
 * Used identically on the device (camera_frames) and in the keyframe database of tool_7,
 * so that both sides of the match live in the same image domain.
 */
export const LOC_W = 48, LOC_H = 32, LOC_FOV = 70;
export function splatGray(xyz: Float32Array, rgb: Uint8Array, pose: Pose, stride = 1): Float32Array {
  const cam = makeCamera(pose, LOC_W, LOC_H, LOC_FOV);
  const { f, r, u } = basis(cam);
  const img = new Float32Array(LOC_W * LOC_H).fill(NaN);
  const zb = new Float32Array(LOC_W * LOC_H).fill(Infinity);
  const e = cam.position;
  const n = xyz.length / 3;
  for (let i = 0; i < n; i += stride) {
    const dx = xyz[i * 3] - e[0], dy = xyz[i * 3 + 1] - e[1], dz = xyz[i * 3 + 2] - e[2];
    const z = dx * f[0] + dy * f[1] + dz * f[2];
    if (z < 0.3 || z > 30) continue;
    const x = Math.round(cam.cx + (cam.fx * (dx * r[0] + dy * r[1] + dz * r[2])) / z);
    const y = Math.round(cam.cy - (cam.fy * (dx * u[0] + dy * u[1] + dz * u[2])) / z);
    if (x < 0 || y < 0 || x >= LOC_W || y >= LOC_H) continue;
    const k = y * LOC_W + x;
    if (z < zb[k]) {
      zb[k] = z;
      img[k] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
    }
  }
  return img;
}

/** Normalized cross-correlation over pixels valid in both images; penalized by coverage mismatch. */
export function ncc(a: Float32Array, b: Float32Array): number {
  let n = 0, sa = 0, sb = 0, va = 0, vb = 0;
  for (let i = 0; i < a.length; i++) {
    const A = !Number.isNaN(a[i]), B = !Number.isNaN(b[i]);
    if (A) va++;
    if (B) vb++;
    if (A && B) { n++; sa += a[i]; sb += b[i]; }
  }
  if (n < 20) return -1;
  const ma = sa / n, mb = sb / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) continue;
    const x = a[i] - ma, y = b[i] - mb;
    num += x * y; da += x * x; db += y * y;
  }
  const corr = num / Math.sqrt(da * db + 1e-9);
  const coverage = n / Math.max(va, vb, 1);
  return corr * 0.6 + coverage * 0.4;
}
