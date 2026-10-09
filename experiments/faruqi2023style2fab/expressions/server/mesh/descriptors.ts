// Per-segment shape descriptors used by [tool_2 match]. Assumes the normalised frame of mesh_2
// (y up, resting on y = 0, centred in x/z, unit diagonal).
import type { SegmentInfo } from '../../shared/types.ts';
import { Mesh, bbox, dualEdges, faceCount, faceGeometry } from './geometry.ts';

export const FEATURE_NAMES = [
  'area fraction',
  'normal coherence (flatness)',
  'mean curvature',
  'build-plate contact',
  'outward vs inward facing',
  'relative size',
  'height of centre',
  'distance from vertical axis',
  'elongation',
  'up-facing',
];

export function segmentDescriptors(mesh: Mesh, faceSegments: ArrayLike<number>, count: number): SegmentInfo[] {
  const geo = faceGeometry(mesh);
  const { normals: n, centroids: c, areas } = geo;
  const nf = faceCount(mesh);
  const box = bbox(mesh.positions);
  const height = Math.max(box.max[1] - box.min[1], 1e-9);
  let maxRadius = 1e-9;
  for (let f = 0; f < nf; f++) maxRadius = Math.max(maxRadius, Math.hypot(c[3 * f], c[3 * f + 2]));
  const totalArea = areas.reduce((a, b) => a + b, 0);

  const acc = Array.from({ length: count }, () => ({
    faces: 0, area: 0, nx: 0, ny: 0, nz: 0, cx: 0, cy: 0, cz: 0, contact: 0, outward: 0, outwardW: 0, curv: 0,
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
    pts: [] as number[], w: [] as number[],
  }));
  for (let f = 0; f < nf; f++) {
    const s = acc[faceSegments[f]];
    const a = areas[f];
    s.faces++;
    s.area += a;
    s.nx += n[3 * f] * a; s.ny += n[3 * f + 1] * a; s.nz += n[3 * f + 2] * a;
    s.cx += c[3 * f] * a; s.cy += c[3 * f + 1] * a; s.cz += c[3 * f + 2] * a;
    if (c[3 * f + 1] - box.min[1] < 0.01 * height && n[3 * f + 1] < -0.9) s.contact += a;
    const r = Math.hypot(c[3 * f], c[3 * f + 2]);
    if (r > 1e-3) {
      s.outward += ((n[3 * f] * c[3 * f] + n[3 * f + 2] * c[3 * f + 2]) / r) * a;
      s.outwardW += a;
    }
    for (let k = 0; k < 3; k++) {
      s.min[k] = Math.min(s.min[k], c[3 * f + k]);
      s.max[k] = Math.max(s.max[k], c[3 * f + k]);
    }
    s.pts.push(c[3 * f], c[3 * f + 1], c[3 * f + 2]);
    s.w.push(a);
  }
  for (const e of dualEdges(mesh, geo)) {
    if (faceSegments[e.f] === faceSegments[e.g]) acc[faceSegments[e.f]].curv += e.angle * e.length;
  }

  return acc.map((s, id) => {
    const A = s.area || 1e-12;
    const centroid: [number, number, number] = [s.cx / A, s.cy / A, s.cz / A];
    const coherence = Math.hypot(s.nx, s.ny, s.nz) / A;
    const meanCurv = Math.log1p((s.curv / A) * 0.05);
    const relSize = Math.hypot(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]) / (box.diag || 1);
    const features = [
      s.area / totalArea,
      coherence,
      meanCurv,
      s.contact / A,
      s.outwardW ? s.outward / s.outwardW : 0,
      relSize,
      (centroid[1] - box.min[1]) / height,
      Math.hypot(centroid[0], centroid[2]) / maxRadius,
      elongation(s.pts, s.w, centroid),
      s.ny / A,
    ];
    return { id, faceCount: s.faces, areaFraction: s.area / totalArea, centroid, features };
  });
}

/** sqrt(λ2/λ1) of the area-weighted covariance (1 = round/compact, 0 = stick-like). */
function elongation(pts: number[], w: number[], c: number[]): number {
  const C = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  let W = 0;
  for (let i = 0; i < w.length; i++) {
    const x = pts[3 * i] - c[0], y = pts[3 * i + 1] - c[1], z = pts[3 * i + 2] - c[2];
    C[0] += w[i] * x * x; C[1] += w[i] * x * y; C[2] += w[i] * x * z;
    C[3] += w[i] * y * y; C[4] += w[i] * y * z; C[5] += w[i] * z * z;
    W += w[i];
  }
  if (!W) return 1;
  const ev = symEig3(C.map((v) => v / W));
  return ev[0] > 1e-15 ? Math.sqrt(Math.max(0, ev[1]) / ev[0]) : 1;
}

/** Eigenvalues of a symmetric 3x3 matrix, descending (analytic). */
function symEig3([a, b, c, d, e, f]: number[]): number[] {
  const p1 = b * b + c * c + e * e;
  if (p1 < 1e-30) return [a, d, f].sort((x, y) => y - x);
  const q = (a + d + f) / 3;
  const p2 = (a - q) ** 2 + (d - q) ** 2 + (f - q) ** 2 + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  const B = [(a - q) / p, b / p, c / p, (d - q) / p, e / p, (f - q) / p];
  const detB = B[0] * (B[3] * B[5] - B[4] * B[4]) - B[1] * (B[1] * B[5] - B[4] * B[2]) + B[2] * (B[1] * B[4] - B[3] * B[2]);
  const r = Math.max(-1, Math.min(1, detB / 2));
  const phi = Math.acos(r) / 3;
  const e1 = q + 2 * p * Math.cos(phi);
  const e3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  return [e1, 3 * q - e1 - e3, e3];
}
