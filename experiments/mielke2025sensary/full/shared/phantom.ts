// Simulated patient phantom: a soft dome on a table with embedded structures.
// Robot frame, millimetres, z up. Skin surface at z = surfaceHeight(x, y).
import { normalize, v, type Vec3 } from './math';

export const PHANTOM_EXTENT = { x: 160, y: 110 };

export function surfaceHeight(x: number, y: number): number {
  return 20 * Math.exp(-(x * x) / (2 * 110 * 110) - (y * y) / (2 * 80 * 80));
}

export function surfaceNormal(x: number, y: number): Vec3 {
  const h = 0.5;
  const dzdx = (surfaceHeight(x + h, y) - surfaceHeight(x - h, y)) / (2 * h);
  const dzdy = (surfaceHeight(x, y + h) - surfaceHeight(x, y - h)) / (2 * h);
  return normalize(v(-dzdx, -dzdy, 1));
}

/** Tissue stiffness: F = K1·d + K2·d² (N, d in mm of indentation). */
export const K1 = 0.6;
export const K2 = 0.01;
export const tissueForce = (depthMm: number) => (depthMm <= 0 ? 0 : K1 * depthMm + K2 * depthMm * depthMm);

/** Embedded structures used by the ultrasound simulator. */
export interface Structure {
  kind: 'vessel' | 'organ' | 'cyst';
  /** vessels: a cylinder along y through (cx, cz); organ/cyst: ellipsoid centre */
  c: Vec3;
  r: Vec3;
}

export const STRUCTURES: Structure[] = [
  { kind: 'vessel', c: v(-30, 0, -25), r: v(6, 0, 6) },
  { kind: 'vessel', c: v(-12, 0, -32), r: v(4, 0, 4) },
  { kind: 'organ', c: v(40, 10, -45), r: v(45, 35, 22) },
  { kind: 'cyst', c: v(45, 20, -38), r: v(7, 7, 6) },
  { kind: 'vessel', c: v(95, 0, -20), r: v(5, 0, 5) },
];
