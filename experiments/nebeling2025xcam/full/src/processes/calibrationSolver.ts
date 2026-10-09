// tool_1 modify (process 12): calibration → aligned_camera.
// Finds the 6-DoF camera pose whose projection of three scene points best matches three
// webcam image points (Levenberg–Marquardt on reprojection error, multi-start). Pure.
import * as THREE from 'three';
import type { Vec3 } from '../types';

export interface PoseParams {
  position: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface Correspondence {
  image: { u: number; v: number }; // normalized, origin top-left
  world: Vec3;
}

const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();

/** Project a world point with a pose (camera looks down -Z, YXZ Euler) into normalized image coords. */
export function projectPoint(pose: PoseParams, vfovDeg: number, aspect: number, w: Vec3): { u: number; v: number; behind: boolean } {
  _e.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
  _m.makeRotationFromEuler(_e).transpose(); // world → camera rotation
  _p.set(w.x - pose.position.x, w.y - pose.position.y, w.z - pose.position.z).applyMatrix4(_m);
  const t = Math.tan((vfovDeg * Math.PI) / 360);
  const z = -_p.z;
  const behind = z < 0.05;
  const zz = Math.max(z, 0.05);
  const x = _p.x / zz / (t * aspect);
  const y = _p.y / zz / t;
  return { u: (x + 1) / 2, v: (1 - y) / 2, behind };
}

function residuals(x: number[], pairs: Correspondence[], fov: number, aspect: number): number[] {
  const pose: PoseParams = { position: { x: x[0], y: x[1], z: x[2] }, yaw: x[3], pitch: x[4], roll: x[5] };
  const r: number[] = [];
  for (const c of pairs) {
    const p = projectPoint(pose, fov, aspect, c.world);
    const pen = p.behind ? 10 : 0;
    r.push(p.u - c.image.u + pen, p.v - c.image.v + pen);
  }
  return r;
}

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

const sq = (r: number[]) => r.reduce((s, v) => s + v * v, 0);

function levenbergMarquardt(x0: number[], pairs: Correspondence[], fov: number, aspect: number, iters = 80) {
  let x = x0.slice();
  let r = residuals(x, pairs, fov, aspect);
  let err = sq(r);
  let lambda = 1e-3;
  for (let it = 0; it < iters && err > 1e-12; it++) {
    const J: number[][] = r.map(() => new Array(6).fill(0));
    for (let j = 0; j < 6; j++) {
      const h = 1e-5;
      const xp = x.slice();
      xp[j] += h;
      const rp = residuals(xp, pairs, fov, aspect);
      for (let i = 0; i < r.length; i++) J[i][j] = (rp[i] - r[i]) / h;
    }
    const JtJ = Array.from({ length: 6 }, (_, a) => Array.from({ length: 6 }, (_, b) => J.reduce((s, row) => s + row[a] * row[b], 0)));
    const Jtr = Array.from({ length: 6 }, (_, a) => J.reduce((s, row, i) => s + row[a] * r[i], 0));
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v + lambda * (v + 1e-6) : v)));
      const dx = solveLinear(A, Jtr.map((v) => -v));
      if (!dx) {
        lambda *= 10;
        continue;
      }
      const xn = x.map((v, i) => v + dx[i]);
      const rn = residuals(xn, pairs, fov, aspect);
      const en = sq(rn);
      if (en < err) {
        x = xn;
        r = rn;
        err = en;
        lambda = Math.max(1e-7, lambda / 3);
        improved = true;
      } else lambda *= 4;
    }
    if (!improved) break;
  }
  return { x, err };
}

/**
 * Solve the aligned camera pose from three (or more) correspondences.
 * Returns the pose and the RMS reprojection error in normalized image units.
 */
export function solveCameraPose(pairs: Correspondence[], vfovDeg: number, aspect: number): { pose: PoseParams; rms: number } {
  if (pairs.length < 3) throw new Error('three point pairs are required');
  const g = pairs.reduce((s, p) => ({ x: s.x + p.world.x / pairs.length, y: s.y + p.world.y / pairs.length, z: s.z + p.world.z / pairs.length }), { x: 0, y: 0, z: 0 });
  const spread = Math.max(0.5, ...pairs.map((p) => Math.hypot(p.world.x - g.x, p.world.y - g.y, p.world.z - g.z)));
  let best: { x: number[]; err: number } | null = null;
  for (let a = 0; a < 12; a++) {
    for (const dm of [1.5, 3, 6]) {
      for (const h of [0.2, 0.8]) {
        const yawOut = (a / 12) * Math.PI * 2;
        const d = spread * dm;
        const pos = { x: g.x + Math.sin(yawOut) * d, y: g.y + h * d, z: g.z + Math.cos(yawOut) * d };
        const dx = g.x - pos.x, dy = g.y - pos.y, dz = g.z - pos.z;
        const x0 = [pos.x, pos.y, pos.z, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), 0];
        const res = levenbergMarquardt(x0, pairs, vfovDeg, aspect, 60);
        if (!best || res.err < best.err) best = res;
      }
    }
  }
  const x = best!.x;
  return {
    pose: { position: { x: x[0], y: x[1], z: x[2] }, yaw: x[3], pitch: x[4], roll: x[5] },
    rms: Math.sqrt(best!.err / (pairs.length * 2)),
  };
}
