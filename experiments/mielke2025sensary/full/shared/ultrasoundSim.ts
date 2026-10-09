// Simulated probe output: ultrasound_image_1 rendered from robot_pose_1 and the contact force.
// This stands in for the physical ultrasound machine attached to the robot-held probe.
import { add, probeAxis, probeLateral, scale, clamp } from './math';
import { STRUCTURES, surfaceHeight } from './phantom';
import type { Pose } from './types';

export const US_WIDTH = 128;
export const US_HEIGHT = 160;
export const US_LATERAL_MM = 50;
export const US_DEPTH_MM = 70;

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 10000) / 10000;
}

function speckle(x: number, y: number, z: number): number {
  const c = 0.7;
  const s = hash3(Math.floor(x / c), Math.floor(y / c), Math.floor(z / c));
  return -Math.log(1 - s * 0.98) * 0.55; // Rayleigh-ish
}

function echogenicity(x: number, y: number, z: number): number {
  let e = 0.42;
  for (const s of STRUCTURES) {
    let d: number;
    if (s.kind === 'vessel') d = Math.hypot((x - s.c.x) / s.r.x, (z - s.c.z) / s.r.z);
    else d = Math.hypot((x - s.c.x) / s.r.x, (y - s.c.y) / s.r.y, (z - s.c.z) / s.r.z);
    if (d < 1) {
      if (s.kind === 'organ') e = d > 0.93 ? 1.2 : 0.62;
      else e = d > 0.88 ? 1.1 : 0.03;
    }
  }
  return e;
}

/** Fill a grayscale RGBA buffer (US_WIDTH × US_HEIGHT). */
export function renderUltrasound(pose: Pose, contactForce: number, out: Uint8ClampedArray, time = 0): void {
  const tip = pose.position;
  const a = probeAxis(pose.orientation);
  const l = probeLateral(pose.orientation);
  const inContact = contactForce > 0.05;
  const coupling = inContact ? clamp(0.25 + contactForce / 5, 0.25, 1) : 0;
  const frameNoise = Math.floor(time * 20);
  for (let j = 0; j < US_HEIGHT; j++) {
    const depth = (j / US_HEIGHT) * US_DEPTH_MM;
    const atten = Math.exp(-depth / 85) * (0.7 + depth / 200);
    for (let i = 0; i < US_WIDTH; i++) {
      const lat = (i / (US_WIDTH - 1) - 0.5) * US_LATERAL_MM;
      const p = add(add(tip, scale(l, lat)), scale(a, depth));
      let val: number;
      if (!inContact) {
        // no coupling: only reverberation near the transducer face
        val = j % 18 < 2 && j < 60 ? 0.25 * (1 - j / 60) : 0.01;
      } else {
        const skin = surfaceHeight(p.x, p.y);
        if (p.z > skin) val = 0.0;
        else if (skin - p.z < 1.5) val = 1.1;
        else val = echogenicity(p.x, p.y, p.z) * speckle(p.x, p.y, p.z) * atten;
        // edge-of-footprint fall-off with weaker coupling
        const edge = Math.abs(lat) / (US_LATERAL_MM / 2);
        val *= coupling > 0.9 ? 1 : clamp(1 - (edge - coupling) * 3, 0, 1);
        val *= coupling;
      }
      val += hash3(i, j, frameNoise) * 0.04;
      const g = clamp(Math.round(val * 210), 0, 255);
      const k = (j * US_WIDTH + i) * 4;
      out[k] = g; out[k + 1] = g; out[k + 2] = g; out[k + 3] = 255;
    }
  }
}

