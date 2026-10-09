// tool_2 select: the AR placement and attention-highlighting algorithm (deterministic).
// Inputs: patient_mask, scene_surfaces, patient_pose, feature_heatmap, virtual_motion.
// Outputs: ar_placement (where the virtual character stands beside the patient) and
// joint_highlights (joints whose angles differ most from the character's, weighted by the heatmap).

import { JOINTS } from './cmas.js';
import { poseAt } from './animations.js';

const LYING_ACTIONS = new Set(['head_elevation', 'leg_raise', 'supine_to_sit']);
const FRONT_ACTIONS = new Set(['arm_raise']);

// Angles compared between patient and character; each is reported at `at`.
export const ANGLES = [
  { name: 'l_elbow', at: 'l_elbow', a: 'l_shoulder', b: 'l_elbow', c: 'l_wrist' },
  { name: 'r_elbow', at: 'r_elbow', a: 'r_shoulder', b: 'r_elbow', c: 'r_wrist' },
  { name: 'l_shoulder', at: 'l_shoulder', a: 'l_hip', b: 'l_shoulder', c: 'l_elbow' },
  { name: 'r_shoulder', at: 'r_shoulder', a: 'r_hip', b: 'r_shoulder', c: 'r_elbow' },
  { name: 'l_hip', at: 'l_hip', a: 'l_shoulder', b: 'l_hip', c: 'l_knee' },
  { name: 'r_hip', at: 'r_hip', a: 'r_shoulder', b: 'r_hip', c: 'r_knee' },
  { name: 'l_knee', at: 'l_knee', a: 'l_hip', b: 'l_knee', c: 'l_ankle' },
  { name: 'r_knee', at: 'r_knee', a: 'r_hip', b: 'r_knee', c: 'r_ankle' },
  { name: 'neck', at: 'head', a: 'head', b: 'mid_shoulder', c: 'mid_hip' },
];

const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];

function withMidpoints(pose) {
  return { ...pose, mid_shoulder: mid(pose.l_shoulder, pose.r_shoulder), mid_hip: mid(pose.l_hip, pose.r_hip) };
}

function angle(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (n === 0) return null;
  const cos = Math.min(1, Math.max(-1, (v1[0] * v2[0] + v1[1] * v2[1]) / n));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Unsigned joint angles in degrees (mirror invariant). `pose` maps joint -> [x, y]. */
export function jointAngles(pose) {
  const p = withMidpoints(pose);
  const out = {};
  for (const A of ANGLES) {
    if (p[A.a] && p[A.b] && p[A.c]) out[A.name] = angle(p[A.a], p[A.b], p[A.c]);
  }
  return out;
}

export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function bboxOfMask(mask) {
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const f of mask.frames) {
    for (const [x, y] of f.polygon) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  if (minX > maxX) return { minX: 0.3, maxX: 0.6, minY: 0.2, maxY: 0.9 };
  return { minX, maxX, minY, maxY };
}

function clipExtent(clip) {
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const pose = poseAt(clip, i / 20);
    for (const j of JOINTS) {
      minX = Math.min(minX, pose[j][0]); maxX = Math.max(maxX, pose[j][0]);
      maxY = Math.max(maxY, pose[j][1]);
    }
  }
  return { minX: minX - 0.06, maxX: maxX + 0.06, height: maxY + 0.06 };
}

function patientFacingMirror(action, pose) {
  if (FRONT_ACTIONS.has(action) || !pose?.frames?.length) return false;
  let sum = 0;
  for (const f of pose.frames) {
    const J = f.joints;
    const ok = (n) => J[n] && (J[n][2] ?? 1) >= 0.3;
    if (!ok('l_hip') || !ok('r_hip')) continue;
    const hipX = (J.l_hip[0] + J.r_hip[0]) / 2;
    if (LYING_ACTIONS.has(action)) {
      // the character lies with the head on the left
      if (ok('head')) sum += J.head[0] < hipX ? 1 : -1;
    } else {
      // the character faces right: knees/feet/hands are in front of the hips
      const front = ['l_knee', 'r_knee', 'l_wrist', 'r_wrist'].filter(ok).map((n) => J[n][0] - hipX);
      if (front.length) sum += Math.sign(front.reduce((a, b) => a + b, 0));
    }
  }
  return sum < 0;
}

function groundAt(x, footY, surfaces) {
  const floor = (surfaces?.surfaces || []).filter((s) => s.label === 'floor' && s.polygon?.length >= 3);
  if (!floor.length || floor.some((s) => pointInPolygon([x, footY], s.polygon))) return footY;
  // scan vertically for the nearest point on a floor surface
  for (let d = 0.01; d < 0.5; d += 0.01) {
    for (const y of [footY + d, footY - d]) {
      if (y > 0 && y < 1 && floor.some((s) => pointInPolygon([x, y], s.polygon))) return y;
    }
  }
  return footY;
}

/** ar_placement: character origin (feet), scale in video-height units, side and mirroring. */
export function computePlacement({ mask, surfaces, pose, clip, video }) {
  const a = (video.width || 16) / (video.height || 9);
  const bb = bboxOfMask(mask);
  const ext = clipExtent(clip);
  const patientExtent = Math.max((bb.maxX - bb.minX) * a, bb.maxY - bb.minY);
  const charExtent = Math.max(ext.maxX - ext.minX, ext.height);
  const scale = Math.min(0.95, Math.max(0.15, patientExtent / charExtent));
  const mirror = patientFacingMirror(clip.action, pose);
  const lx0 = mirror ? -ext.maxX : ext.minX; // leftmost local x after mirroring
  const lx1 = mirror ? -ext.minX : ext.maxX;
  const gap = 0.03;
  const freeLeft = bb.minX * a;
  const freeRight = (1 - bb.maxX) * a;
  const side = freeRight >= freeLeft ? 'right' : 'left';
  let originH = side === 'right' ? bb.maxX * a + gap - lx0 * scale : bb.minX * a - gap - lx1 * scale;
  // keep the character inside the frame, even if it then overlaps the patient
  originH = Math.min(a - lx1 * scale, Math.max(-lx0 * scale, originH));
  const originX = originH / a;
  const footY = groundAt(originX, bb.maxY, surfaces);
  return { side, originX, footY, scale, mirror, aspect: a, patientBox: bb };
}

/** Map a character-local point to normalized video coordinates. */
export function toVideo(placement, [lx, ly]) {
  const s = placement.mirror ? -1 : 1;
  return [placement.originX + (s * lx * placement.scale) / placement.aspect, placement.footY - ly * placement.scale];
}

export function interpolateFrames(frames, t, key) {
  if (!frames?.length) return null;
  if (t <= frames[0].t) return frames[0][key];
  for (let i = 0; i < frames.length - 1; i++) {
    if (t <= frames[i + 1].t) {
      return (t - frames[i].t) < (frames[i + 1].t - t) ? frames[i][key] : frames[i + 1][key];
    }
  }
  return frames[frames.length - 1][key];
}

function heatAt(point, regions = []) {
  let w = 0;
  for (const r of regions) if (Math.hypot(point[0] - r.x, point[1] - r.y) <= r.r) w += r.weight;
  return w;
}

/** joint_highlights: per sampled frame, the joints that differ most from virtual_motion. */
export function computeHighlights({ pose, heatmap, clip, video, topK = 3, minDiff = 20 }) {
  const a = (video.width || 16) / (video.height || 9);
  const duration = video.duration || 1;
  const frames = [];
  const totals = {};
  for (const f of pose.frames) {
    const J = {};
    for (const j of JOINTS) {
      const v = f.joints[j];
      if (v && (v[2] ?? 1) >= 0.3) J[j] = [v[0] * a, -v[1]];
    }
    const patientAngles = jointAngles(J);
    const virtualAngles = jointAngles(poseAt(clip, f.t / duration));
    const regions = interpolateFrames(heatmap?.frames, f.t, 'regions') || [];
    const list = [];
    for (const A of ANGLES) {
      if (patientAngles[A.name] == null || virtualAngles[A.name] == null) continue;
      const diff = Math.abs(patientAngles[A.name] - virtualAngles[A.name]);
      const heat = J[A.at] ? heatAt(f.joints[A.at], regions) : 0;
      const score = diff * (1 + heat);
      list.push({ angle: A.name, joint: A.at, diff: Math.round(diff), heat: +heat.toFixed(2), score: +score.toFixed(1) });
      totals[A.name] ??= { angle: A.name, joint: A.at, sumDiff: 0, sumScore: 0, n: 0 };
      totals[A.name].sumDiff += diff; totals[A.name].sumScore += score; totals[A.name].n += 1;
    }
    list.sort((x, y) => y.score - x.score);
    frames.push({ t: f.t, joints: list.filter((x) => x.diff >= minDiff).slice(0, topK) });
  }
  const summary = Object.values(totals)
    .map((x) => ({ angle: x.angle, joint: x.joint, meanDiff: Math.round(x.sumDiff / x.n), score: +(x.sumScore / x.n).toFixed(1) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, topK);
  return { frames, summary };
}

/** tool_2 select */
export function placeAndHighlight({ mask, surfaces, pose, heatmap, clip, video }) {
  return {
    ar_placement: computePlacement({ mask, surfaces, pose, clip, video }),
    joint_highlights: computeHighlights({ pose, heatmap, clip, video }),
  };
}
