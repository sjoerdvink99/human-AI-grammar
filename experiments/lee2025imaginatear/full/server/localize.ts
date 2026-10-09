// tool_7 — visual localization service. Matches the phone's camera_frames against a keyframe database
// rendered from the scanned point cloud (same low-res splat renderer on both sides), then refines locally.
import { readFileSync, existsSync } from 'node:fs';
import type { Pose, Vec3 } from '../shared/types.js';
import { splatGray, ncc } from '../shared/camera.js';
import { SCENE_DIR } from './paths.js';

interface Cloud { xyz: Float32Array; rgb: Uint8Array }
interface Key { pose: Pose; img: Float32Array }
let cloud: Cloud | null = null;
let db: Key[] | null = null;

export function loadCloud(): Cloud | null {
  if (cloud) return cloud;
  const f = `${SCENE_DIR}/points.bin`;
  if (!existsSync(f)) return null;
  const meta = JSON.parse(readFileSync(`${SCENE_DIR}/points.json`, 'utf8')) as { count: number };
  const buf = readFileSync(f);
  const n = meta.count;
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  cloud = { xyz: new Float32Array(ab, 0, n * 3), rgb: new Uint8Array(ab, n * 12, n * 3) };
  return cloud;
}

export function invalidate() { cloud = null; db = null; }

const YAWS = 16;
function buildDb(c: Cloud): Key[] {
  const keys: Key[] = [];
  for (let x = -10; x <= 10; x += 2) for (let z = -10; z <= 10; z += 2)
    for (let k = 0; k < YAWS; k++) {
      const pose: Pose = { position: [x, 1.5, z], yaw: (k / YAWS) * Math.PI * 2, pitch: -0.1 };
      keys.push({ pose, img: splatGray(c.xyz, c.rgb, pose, 3) });
    }
  return keys;
}

/** Average score of all captured frames given a candidate pose for the first frame (frames share the yaw offsets sent by the device). */
function score(c: Cloud, frames: { img: Float32Array; dyaw: number }[], pose: Pose, stride: number) {
  let s = 0;
  for (const f of frames) s += ncc(f.img, splatGray(c.xyz, c.rgb, { ...pose, yaw: pose.yaw + f.dyaw }, stride));
  return s / frames.length;
}

/**
 * [tool_7 match] scene_graph_1 + camera_frames_1 → user_pose_1.
 * frames: low-res grayscale captures (null = empty pixel) with the device's relative yaw for each capture
 * (from the phone's IMU; only relative rotation is known, not where the phone is).
 */
export function localize(frames: { pixels: (number | null)[]; dyaw: number; pitch: number }[]): { pose: Pose; confidence: number } {
  const c = loadCloud();
  if (!c) throw new Error('No scan available — run process 1 first.');
  db ??= buildDb(c);
  const F = frames.map((f) => ({ img: Float32Array.from(f.pixels, (v) => (v === null ? NaN : v)), dyaw: f.dyaw }));
  // coarse: first frame against DB, then check consistency with the other frames for the top candidates
  const ranked = db.map((k) => ({ k, s: ncc(F[0].img, k.img) })).sort((a, b) => b.s - a.s).slice(0, 24);
  let best = { pose: ranked[0].k.pose, s: -Infinity };
  for (const r of ranked) {
    const s = score(c, F, r.k.pose, 3);
    if (s > best.s) best = { pose: r.k.pose, s };
  }
  // local refinement (coordinate descent, shrinking steps)
  let pose: Pose = { ...best.pose, pitch: frames[0]?.pitch ?? -0.1 };
  let cur = score(c, F, pose, 1);
  for (const [dp, dy] of [[1.0, 0.2], [0.5, 0.1], [0.25, 0.05], [0.1, 0.02]] as const) {
    let improved = true, iter = 0;
    while (improved && iter++ < 8) {
      improved = false;
      const cands: Pose[] = [
        { ...pose, position: [pose.position[0] + dp, 1.5, pose.position[2]] as Vec3 },
        { ...pose, position: [pose.position[0] - dp, 1.5, pose.position[2]] as Vec3 },
        { ...pose, position: [pose.position[0], 1.5, pose.position[2] + dp] as Vec3 },
        { ...pose, position: [pose.position[0], 1.5, pose.position[2] - dp] as Vec3 },
        { ...pose, yaw: pose.yaw + dy }, { ...pose, yaw: pose.yaw - dy },
      ];
      for (const cand of cands) {
        const s = score(c, F, cand, 1);
        if (s > cur) { cur = s; pose = cand; improved = true; }
      }
    }
  }
  pose.yaw = ((pose.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { pose: { ...pose, position: pose.position.map((v) => +v.toFixed(2)) as Vec3, yaw: +pose.yaw.toFixed(3) }, confidence: +Math.max(0, cur).toFixed(3) };
}
