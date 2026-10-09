// Process 12, [tool_1 modify]: calibration (4 image points of known floor markers) -> aligned_camera (record).
import type { Vec3 } from './state';

/** aligned_camera: artifact record — pose of the physical webcam in scene coordinates. */
export interface AlignedCamera {
  position: Vec3;
  /** rotation of the camera in world (three.js convention: looks down -Z, +Y up), quaternion x,y,z,w */
  quaternion: [number, number, number, number];
  fov: number; // vertical, degrees (assumed)
  reprojectionError: number; // pixels
}

/** calibration: instruction spatial */
export interface CalibrationPoint {
  world: [number, number]; // floor x,z
  image: [number, number]; // pixel u,v (origin top-left)
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('Degenerate calibration points (three are collinear?)');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Homography H (3x3 row-major) mapping floor (x,z,1) -> image (u,v,1). */
export function homography(pts: CalibrationPoint[]): number[] {
  if (pts.length !== 4) throw new Error('Need exactly 4 points');
  const A: number[][] = [];
  const b: number[] = [];
  for (const { world: [x, z], image: [u, v] } of pts) {
    A.push([x, z, 1, 0, 0, 0, -u * x, -u * z]);
    b.push(u);
    A.push([0, 0, 0, x, z, 1, -v * x, -v * z]);
    b.push(v);
  }
  return [...solve(A, b), 1];
}

const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a: number[]) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: number[], s: number) => a.map((x) => x * s);

/** Recover pose from the homography given an assumed vertical fov (pinhole, principal point at the image centre). */
export function poseFromHomography(pts: CalibrationPoint[], width: number, height: number, fovDeg: number): AlignedCamera {
  const H = homography(pts);
  const f = height / 2 / Math.tan((fovDeg * Math.PI) / 360);
  const cx = width / 2;
  const cy = height / 2;
  // M = K^-1 H, columns m1 (x), m2 (z), m3 (t)
  const col = (j: number) => [(H[j] - cx * H[6 + j]) / f, (H[3 + j] - cy * H[6 + j]) / f, H[6 + j]];
  const m1 = col(0);
  const m2 = col(1);
  const m3 = col(2);
  let lambda = 2 / (nrm(m1) + nrm(m2));
  if (m3[2] * lambda < 0) lambda = -lambda; // plane must be in front of the camera
  const cX = scale(m1, lambda);
  let cZ = scale(m2, lambda);
  const t = scale(m3, lambda);
  // orthonormalise: Gram–Schmidt
  const nx = scale(cX, 1 / nrm(cX));
  const dz = cZ[0] * nx[0] + cZ[1] * nx[1] + cZ[2] * nx[2];
  cZ = [cZ[0] - dz * nx[0], cZ[1] - dz * nx[1], cZ[2] - dz * nx[2]];
  const nz = scale(cZ, 1 / nrm(cZ));
  const ny = cross(nz, nx); // world Y column (right-handed: z × x = y)
  // R (world -> camera, CV convention), columns nx, ny, nz
  const R = [
    [nx[0], ny[0], nz[0]],
    [nx[1], ny[1], nz[1]],
    [nx[2], ny[2], nz[2]],
  ];
  // camera centre C = -R^T t
  const C: Vec3 = [0, 1, 2].map((i) => -(R[0][i] * t[0] + R[1][i] * t[1] + R[2][i] * t[2])) as Vec3;
  // three.js camera: world->cam(GL) = F R, F = diag(1,-1,-1); camera world rotation = (F R)^T
  const G = [R[0], R[1].map((x) => -x), R[2].map((x) => -x)];
  const W = [
    [G[0][0], G[1][0], G[2][0]],
    [G[0][1], G[1][1], G[2][1]],
    [G[0][2], G[1][2], G[2][2]],
  ];
  const quaternion = quatFromMatrix(W);
  // reprojection error
  let err = 0;
  for (const p of pts) {
    const X = [p.world[0], 0, p.world[1]];
    const pc = [0, 1, 2].map((i) => R[i][0] * X[0] + R[i][1] * X[1] + R[i][2] * X[2] + t[i]);
    const u = (f * pc[0]) / pc[2] + cx;
    const v = (f * pc[1]) / pc[2] + cy;
    err += Math.hypot(u - p.image[0], v - p.image[1]);
  }
  return { position: C, quaternion, fov: fovDeg, reprojectionError: err / pts.length };
}

function quatFromMatrix(m: number[][]): [number, number, number, number] {
  const tr = m[0][0] + m[1][1] + m[2][2];
  let x, y, z, w;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s;
    x = (m[2][1] - m[1][2]) * s;
    y = (m[0][2] - m[2][0]) * s;
    z = (m[1][0] - m[0][1]) * s;
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]);
    w = (m[2][1] - m[1][2]) / s;
    x = 0.25 * s;
    y = (m[0][1] + m[1][0]) / s;
    z = (m[0][2] + m[2][0]) / s;
  } else if (m[1][1] > m[2][2]) {
    const s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]);
    w = (m[0][2] - m[2][0]) / s;
    x = (m[0][1] + m[1][0]) / s;
    y = 0.25 * s;
    z = (m[1][2] + m[2][1]) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]);
    w = (m[1][0] - m[0][1]) / s;
    x = (m[0][2] + m[2][0]) / s;
    y = (m[1][2] + m[2][1]) / s;
    z = 0.25 * s;
  }
  return [x, y, z, w];
}
