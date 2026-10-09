// tool_7 match (process 2): scene_graph_1 (+ the map it was built from) + camera_frames_1 → user_pose_1.
// Render-and-compare relocalisation: the labelled map point cloud is rendered from candidate
// poses and compared with the live camera frame; the best pose is refined by coordinate descent.
// The result also yields the map-from-device transform E used to anchor virtual content.
import * as THREE from "three";
import type { CameraPose, PointCloud, Pose } from "../../shared/types";
import { renderRgb } from "./capture";

export const LOC_W = 96;
export const LOC_H = 72;

/** yaw-only rigid transform: map = R(yaw)·device + t */
export interface YawTransform {
  yawDeg: number;
  t: [number, number]; // x, z
}

export function applyYawT(T: YawTransform, p: [number, number, number], yawDeg: number): { p: [number, number, number]; yawDeg: number } {
  const a = (T.yawDeg * Math.PI) / 180;
  const x = Math.cos(a) * p[0] + Math.sin(a) * p[2] + T.t[0];
  const z = -Math.sin(a) * p[0] + Math.cos(a) * p[2] + T.t[1];
  return { p: [x, p[1], z], yawDeg: yawDeg + T.yawDeg };
}
export function invertYawT(T: YawTransform): YawTransform {
  const a = (-T.yawDeg * Math.PI) / 180;
  const [tx, tz] = T.t;
  return { yawDeg: -T.yawDeg, t: [-(Math.cos(a) * tx + Math.sin(a) * tz), -(-Math.sin(a) * tx + Math.cos(a) * tz)] };
}
export function yawTMatrix(T: YawTransform): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY((T.yawDeg * Math.PI) / 180).setPosition(T.t[0], 0, T.t[1]);
}

export class Localizer {
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(60, LOC_W / LOC_H, 0.05, 200);
  constructor(cloud: PointCloud, private keyframes: CameraPose[]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(cloud.positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(cloud.colors, 3));
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true })));
  }

  private score(frame: Uint8ClampedArray, x: number, z: number, yawDeg: number, height: number, pitchDeg: number): number {
    this.cam.position.set(x, height, z);
    this.cam.rotation.set((pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180, 0, "YXZ");
    this.cam.updateMatrixWorld();
    const r = renderRgb(this.scene, this.cam, LOC_W, LOC_H, false);
    // brightness/contrast-normalised colour difference over pixels the map covers
    const mr = [0, 0, 0], mf = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < r.length; i += 4) {
      if (r[i + 3] === 0) continue;
      n++;
      for (let c = 0; c < 3; c++) { mr[c] += r[i + c]; mf[c] += frame[i + c]; }
    }
    if (n < 50) return 1e9;
    for (let c = 0; c < 3; c++) { mr[c] /= n; mf[c] /= n; }
    let diff = 0;
    for (let i = 0; i < r.length; i += 4) {
      if (r[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) diff += Math.abs(r[i + c] - mr[c] - (frame[i + c] - mf[c]));
    }
    const coverage = n / (LOC_W * LOC_H);
    return diff / n / 3 + Math.max(0, 0.45 - coverage) * 120;
  }

  /** frame: live camera frame (LOC_W×LOC_H RGBA). prior: predicted map pose if known. */
  localize(frame: Uint8ClampedArray, height: number, pitchDeg: number, prior: Pose | null): { pose: Pose; score: number } {
    const cands: [number, number, number][] = [];
    if (prior) cands.push([prior.position[0], prior.position[2], prior.yawDeg]);
    for (const k of this.keyframes) {
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...k.quaternion), "YXZ");
      const yaw = (e.y * 180) / Math.PI;
      for (const dy of [-60, -30, 0, 30, 60]) cands.push([k.position[0], k.position[2], yaw + dy]);
    }
    let best = cands[0], bestS = Infinity;
    for (const c of cands) {
      const s = this.score(frame, c[0], c[1], c[2], height, pitchDeg);
      if (s < bestS) { bestS = s; best = c; }
    }
    let step = [1.0, 1.0, 12];
    for (let round = 0; round < 6; round++) {
      let improved = true;
      while (improved) {
        improved = false;
        for (let d = 0; d < 3; d++)
          for (const sgn of [-1, 1]) {
            const c: [number, number, number] = [...best];
            c[d] += sgn * step[d];
            const s = this.score(frame, c[0], c[1], c[2], height, pitchDeg);
            if (s < bestS) { bestS = s; best = c; improved = true; }
          }
      }
      step = step.map((v) => v / 2);
    }
    return { pose: { position: [best[0], height, best[1]], yawDeg: best[2] }, score: bestS };
  }
}
