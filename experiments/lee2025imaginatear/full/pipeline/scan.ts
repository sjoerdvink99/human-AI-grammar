// Synthetic capture of an outdoor location. Produces the inputs of process 1:
// rgb_frames_1, depth_maps_1 (LiDAR-like, limited range) and camera_poses_1.
// The ground-truth geometry below is never read by the pipeline steps; they only see the frames.
import type { CameraPose, Vec3 } from '../shared/types.js';
import { makeCamera, pixelRay } from '../shared/camera.js';

type Prim =
  | { type: 'box'; min: Vec3; max: Vec3; color: Vec3; pattern?: 'windows' | 'planks' }
  | { type: 'cyl'; c: Vec3; r: number; h: number; color: Vec3; top?: Vec3 }
  | { type: 'sphere'; c: Vec3; r: number; color: Vec3 };

export const LOCATION = 'Willow Plaza (synthetic scan)';
export const BOUNDS = { min: [-12, 0, -12] as Vec3, max: [12, 8, 12] as Vec3 };
export const FRAME_W = 160, FRAME_H = 120, SENSOR_RANGE = 6;

const SKIN: Vec3 = [226, 182, 150];
const WORLD: Prim[] = [
  // building facade along the north edge
  { type: 'box', min: [-12, 0, -12.6], max: [12, 6, -11.6], color: [214, 196, 160], pattern: 'windows' },
  // fountain with water
  { type: 'cyl', c: [0, 0, 0], r: 1.6, h: 0.6, color: [150, 150, 158], top: [70, 130, 200] },
  { type: 'cyl', c: [0, 0.6, 0], r: 0.25, h: 0.8, color: [150, 150, 158] },
  // benches
  { type: 'box', min: [-5, 0, 2.7], max: [-3, 0.45, 3.3], color: [128, 82, 44], pattern: 'planks' },
  { type: 'box', min: [3, 0, 2.7], max: [5, 0.45, 3.3], color: [128, 82, 44], pattern: 'planks' },
  // trees
  ...tree([-7, 0, -6]), ...tree([7, 0, -6]), ...tree([-8, 0, 7]),
  // lamp posts
  ...lamp([-2.5, 0, -5]), ...lamp([2.5, 0, -5]),
  // trash bin
  { type: 'cyl', c: [6, 0, 4], r: 0.3, h: 0.9, color: [40, 90, 60] },
  // planter
  { type: 'box', min: [-4, 0, -8], max: [-2, 0.6, -7], color: [170, 100, 70] },
  { type: 'sphere', c: [-3, 0.75, -7.5], r: 0.45, color: [200, 60, 90] },
  // a passer-by (privacy blurring target)
  { type: 'cyl', c: [4, 0, -2], r: 0.12, h: 0.85, color: [40, 40, 70] },
  { type: 'cyl', c: [4, 0.85, -2], r: 0.24, h: 0.7, color: [180, 40, 40] },
  { type: 'sphere', c: [4, 1.7, -2], r: 0.14, color: SKIN },
];

function tree(p: Vec3): Prim[] {
  return [
    { type: 'cyl', c: p, r: 0.2, h: 2.6, color: [92, 64, 40] },
    { type: 'sphere', c: [p[0], 3.4, p[2]], r: 1.3, color: [60, 130, 55] },
  ];
}
function lamp(p: Vec3): Prim[] {
  return [
    { type: 'cyl', c: p, r: 0.07, h: 3.4, color: [35, 35, 40] },
    { type: 'sphere', c: [p[0], 3.55, p[2]], r: 0.2, color: [250, 230, 150] },
  ];
}

interface Hit { t: number; n: Vec3; color: Vec3 }

function intersect(o: Vec3, d: Vec3, p: Prim): Hit | null {
  if (p.type === 'sphere') {
    const oc = [o[0] - p.c[0], o[1] - p.c[1], o[2] - p.c[2]];
    const b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
    const c = oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - p.r * p.r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0.01) return null;
    const h = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    return { t, n: [(h[0] - p.c[0]) / p.r, (h[1] - p.c[1]) / p.r, (h[2] - p.c[2]) / p.r], color: p.color };
  }
  if (p.type === 'box') {
    let tmin = -Infinity, tmax = Infinity, axis = 0, sign = 1;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (o[i] < p.min[i] || o[i] > p.max[i]) return null; continue; }
      let t1 = (p.min[i] - o[i]) / d[i], t2 = (p.max[i] - o[i]) / d[i];
      let s = -1;
      if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
      tmax = Math.min(tmax, t2);
    }
    if (tmin > tmax || tmin < 0.01) return null;
    const n: Vec3 = [0, 0, 0]; n[axis] = sign;
    const h = [o[0] + d[0] * tmin, o[1] + d[1] * tmin, o[2] + d[2] * tmin];
    let color = p.color;
    if (p.pattern === 'windows' && axis === 2) {
      const wx = ((h[0] % 3) + 3) % 3, wy = h[1] % 2;
      if (wx > 0.8 && wx < 2.2 && wy > 0.7 && wy < 1.6 && h[1] > 1) color = [90, 110, 130];
    }
    if (p.pattern === 'planks' && Math.floor(h[2] * 10) % 2 === 0) color = [110, 70, 38];
    return { t: tmin, n, color };
  }
  // vertical capped cylinder
  let best: Hit | null = null;
  const ox = o[0] - p.c[0], oz = o[2] - p.c[2];
  const a = d[0] * d[0] + d[2] * d[2];
  if (a > 1e-9) {
    const b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - p.r * p.r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const y = o[1] + d[1] * t;
      if (t > 0.01 && y >= p.c[1] && y <= p.c[1] + p.h) best = { t, n: [(ox + d[0] * t) / p.r, 0, (oz + d[2] * t) / p.r], color: p.color };
    }
  }
  if (Math.abs(d[1]) > 1e-9) {
    const t = (p.c[1] + p.h - o[1]) / d[1];
    const x = ox + d[0] * t, z = oz + d[2] * t;
    if (t > 0.01 && x * x + z * z <= p.r * p.r && (!best || t < best.t)) best = { t, n: [0, 1, 0], color: p.top ?? p.color };
  }
  return best;
}

const SUN: Vec3 = (() => { const v = [0.4, 0.8, 0.3]; const n = Math.hypot(...v); return v.map((x) => x / n) as Vec3; })();

function ground(h: Vec3): Vec3 {
  const grass = h[0] < -6 && h[2] > 3; // lawn in the south-west corner
  if (grass) return [92 + ((h[0] * 7) % 3) * 4, 150, 80];
  const tile = (Math.floor(h[0]) + Math.floor(h[2])) % 2 === 0;
  return tile ? [168, 166, 160] : [150, 148, 144];
}

function trace(o: Vec3, d: Vec3): { t: number; rgb: Vec3 } | null {
  let best: Hit | null = null;
  for (const p of WORLD) {
    const h = intersect(o, d, p);
    if (h && (!best || h.t < best.t)) best = h;
  }
  if (d[1] < -1e-6) {
    const t = -o[1] / d[1];
    const h: Vec3 = [o[0] + d[0] * t, 0, o[2] + d[2] * t];
    if (Math.abs(h[0]) < 14 && Math.abs(h[2]) < 14 && (!best || t < best.t)) best = { t, n: [0, 1, 0], color: ground(h) };
  }
  if (!best) return null;
  const lam = Math.max(0, best.n[0] * SUN[0] + best.n[1] * SUN[1] + best.n[2] * SUN[2]);
  const k = 0.55 + 0.45 * lam;
  return { t: best.t, rgb: best.color.map((c) => Math.min(255, c * k)) as Vec3 };
}

export interface RawFrame {
  index: number;
  pose: CameraPose;
  rgb: Uint8Array; // w*h*3
  depth: Float32Array; // z-depth meters, 0 = missing
}

/** Deterministic pseudo random generator for sensor noise. */
function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

export function capturePoses(): CameraPose[] {
  const poses: CameraPose[] = [];
  // outer loop looking inward, inner loop looking outward
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const pos: Vec3 = [Math.sin(a) * 7.5, 1.5, Math.cos(a) * 7.5];
    poses.push(makeCamera({ position: pos, yaw: a + 0.15 * Math.sin(i), pitch: -0.18 }, FRAME_W, FRAME_H));
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const pos: Vec3 = [Math.sin(a) * 3.5, 1.5, Math.cos(a) * 3.5];
    poses.push(makeCamera({ position: pos, yaw: a + Math.PI, pitch: -0.12 }, FRAME_W, FRAME_H));
  }
  return poses;
}

export function captureScan(): RawFrame[] {
  const rand = rng(42);
  return capturePoses().map((pose, index) => {
    const rgb = new Uint8Array(FRAME_W * FRAME_H * 3);
    const depth = new Float32Array(FRAME_W * FRAME_H);
    for (let y = 0; y < FRAME_H; y++) {
      for (let x = 0; x < FRAME_W; x++) {
        const { dir, zPerT } = pixelRay(pose, x + 0.5, y + 0.5);
        const hit = trace(pose.position, dir);
        const k = y * FRAME_W + x;
        let c: Vec3;
        if (hit) {
          c = hit.rgb;
          const z = hit.t * zPerT;
          depth[k] = z <= SENSOR_RANGE ? z + (rand() - 0.5) * 0.02 : 0;
        } else {
          const s = Math.max(0, dir[1]);
          c = [150 + 60 * s, 190 + 40 * s, 235];
          depth[k] = 0;
        }
        for (let ch = 0; ch < 3; ch++) rgb[k * 3 + ch] = Math.max(0, Math.min(255, Math.round(c[ch] + (rand() - 0.5) * 6)));
      }
    }
    return { index, pose, rgb, depth };
  });
}
