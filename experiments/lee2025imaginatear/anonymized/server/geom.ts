// Camera / vector helpers (three.js conventions: y up, camera looks down -z).
import type { CameraPose, Quat, Vec3 } from './types.js';

export function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}
export const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function focal(pose: Pick<CameraPose, 'fovY' | 'height'>) {
  return pose.height / 2 / Math.tan((pose.fovY * Math.PI) / 360);
}

/** Pixel (u,v) with z-depth → world point. */
export function backproject(pose: CameraPose, u: number, v: number, z: number): Vec3 {
  const f = focal(pose);
  const cam: Vec3 = [((u - pose.width / 2) / f) * z, (-(v - pose.height / 2) / f) * z, -z];
  return add(rotate(pose.quaternion, cam), pose.position);
}

/** World point → pixel (u,v) and z-depth (z<=0 means behind camera). */
export function project(pose: CameraPose, p: Vec3): { u: number; v: number; z: number } {
  const cam = rotate(conj(pose.quaternion), sub(p, pose.position));
  const z = -cam[2];
  const f = focal(pose);
  return { u: (cam[0] / z) * f + pose.width / 2, v: (-cam[1] / z) * f + pose.height / 2, z };
}

export function yawOf(q: Quat): number {
  const f = rotate(q, [0, 0, -1]);
  return (Math.atan2(-f[0], -f[2]) * 180) / Math.PI;
}

export function quatFromYawPitch(yawDeg: number, pitchDeg: number): Quat {
  // q = qYaw * qPitch (YXZ order)
  const hy = (yawDeg * Math.PI) / 360;
  const hp = (pitchDeg * Math.PI) / 360;
  const qy: Quat = [0, Math.sin(hy), 0, Math.cos(hy)];
  const qp: Quat = [Math.sin(hp), 0, 0, Math.cos(hp)];
  return mul(qy, qp);
}

export function mul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function percentile(arr: number[], q: number) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
