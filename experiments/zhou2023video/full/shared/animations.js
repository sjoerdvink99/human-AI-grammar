// animation_library: virtual-character animations of each CMAS action performed at each grade.
// There are no 3D assets, so each clip is a procedural keyframe animation of a 13-joint
// character. Coordinates are character-local: x to the right, y up, feet on y = 0,
// standing height about 1.0.
// tool_1 match = matchAnimation(action, grade): deterministic retrieval from the library.

import { CMAS_ACTIONS, JOINTS, gradesFor } from './cmas.js';

const P = (o) => o; // readability helper for pose literals

const F_STAND = P({
  head: [0, 0.92], l_shoulder: [-0.12, 0.8], r_shoulder: [0.12, 0.8],
  l_elbow: [-0.15, 0.62], r_elbow: [0.15, 0.62], l_wrist: [-0.16, 0.46], r_wrist: [0.16, 0.46],
  l_hip: [-0.07, 0.5], r_hip: [0.07, 0.5], l_knee: [-0.08, 0.27], r_knee: [0.08, 0.27],
  l_ankle: [-0.08, 0.03], r_ankle: [0.08, 0.03],
});
const F_ARMS_SHOULDER = { ...F_STAND, l_elbow: [-0.3, 0.8], r_elbow: [0.3, 0.8], l_wrist: [-0.46, 0.8], r_wrist: [0.46, 0.8] };
const F_ARMS_HEAD_BENT = { ...F_STAND, l_elbow: [-0.24, 0.95], r_elbow: [0.24, 0.95], l_wrist: [-0.16, 1.07], r_wrist: [0.16, 1.07] };
const F_ARMS_UP = { ...F_STAND, l_elbow: [-0.15, 0.98], r_elbow: [0.15, 0.98], l_wrist: [-0.16, 1.15], r_wrist: [0.16, 1.15] };

const S_STAND = P({
  head: [0.02, 0.92], l_shoulder: [0, 0.8], r_shoulder: [0.01, 0.8],
  l_elbow: [0, 0.62], r_elbow: [0.02, 0.62], l_wrist: [0.01, 0.46], r_wrist: [0.03, 0.46],
  l_hip: [0, 0.5], r_hip: [0.01, 0.5], l_knee: [0.01, 0.27], r_knee: [0.02, 0.27],
  l_ankle: [0, 0.03], r_ankle: [0.01, 0.03],
});
const S_SIT_CHAIR = P({
  head: [-0.06, 0.71], l_shoulder: [-0.08, 0.59], r_shoulder: [-0.07, 0.59],
  l_elbow: [-0.02, 0.42], r_elbow: [-0.01, 0.42], l_wrist: [0.1, 0.33], r_wrist: [0.11, 0.33],
  l_hip: [-0.05, 0.29], r_hip: [-0.04, 0.29], l_knee: [0.18, 0.29], r_knee: [0.19, 0.29],
  l_ankle: [0.18, 0.03], r_ankle: [0.19, 0.03],
});
const S_CHAIR_LEAN = {
  ...S_SIT_CHAIR, head: [0.22, 0.66], l_shoulder: [0.14, 0.58], r_shoulder: [0.15, 0.58],
  l_elbow: [0.15, 0.42], r_elbow: [0.16, 0.42], l_wrist: [0.18, 0.32], r_wrist: [0.19, 0.32],
  l_hip: [0.0, 0.33], r_hip: [0.01, 0.33],
};
const S_LIE = P({
  head: [-0.46, 0.07], l_shoulder: [-0.33, 0.06], r_shoulder: [-0.33, 0.07],
  l_elbow: [-0.16, 0.04], r_elbow: [-0.16, 0.05], l_wrist: [-0.02, 0.04], r_wrist: [-0.02, 0.05],
  l_hip: [0.03, 0.06], r_hip: [0.03, 0.07], l_knee: [0.26, 0.05], r_knee: [0.26, 0.06],
  l_ankle: [0.49, 0.04], r_ankle: [0.49, 0.05],
});
const S_HEAD_UP = { ...S_LIE, head: [-0.41, 0.18], l_shoulder: [-0.32, 0.08], r_shoulder: [-0.32, 0.09] };
const S_LEG_UP = { ...S_LIE, r_knee: [0.19, 0.23], r_ankle: [0.36, 0.4] };
const S_HALF_SIT = {
  ...S_LIE, head: [-0.28, 0.33], l_shoulder: [-0.2, 0.24], r_shoulder: [-0.2, 0.25],
  l_elbow: [-0.24, 0.06], r_elbow: [-0.23, 0.07], l_wrist: [-0.12, 0.04], r_wrist: [-0.11, 0.05],
};
const S_SIT_FLOOR = {
  ...S_LIE, head: [0.0, 0.48], l_shoulder: [-0.02, 0.36], r_shoulder: [-0.01, 0.36],
  l_elbow: [0.04, 0.2], r_elbow: [0.05, 0.2], l_wrist: [0.14, 0.08], r_wrist: [0.15, 0.08],
};
const S_KNEEL = P({
  head: [0.05, 0.7], l_shoulder: [0.03, 0.58], r_shoulder: [0.04, 0.58],
  l_elbow: [0.04, 0.4], r_elbow: [0.05, 0.4], l_wrist: [0.06, 0.26], r_wrist: [0.07, 0.26],
  l_hip: [0.02, 0.28], r_hip: [0.03, 0.28], l_knee: [0.02, 0.04], r_knee: [0.03, 0.04],
  l_ankle: [-0.2, 0.03], r_ankle: [-0.19, 0.03],
});
const S_HALF_KNEEL = {
  ...S_KNEEL, r_knee: [0.2, 0.22], r_ankle: [0.2, 0.03], l_hip: [0.02, 0.3], r_hip: [0.03, 0.3],
  head: [0.11, 0.72], l_shoulder: [0.08, 0.6], r_shoulder: [0.09, 0.6],
  l_elbow: [0.12, 0.42], r_elbow: [0.13, 0.42], l_wrist: [0.18, 0.24], r_wrist: [0.19, 0.24],
};
const S_STEP1 = {
  ...S_STAND, r_ankle: [0.22, 0.18], r_knee: [0.22, 0.4], l_hip: [0.06, 0.52], r_hip: [0.07, 0.52],
  l_shoulder: [0.1, 0.81], r_shoulder: [0.11, 0.81], head: [0.12, 0.93],
  l_elbow: [0.1, 0.63], r_elbow: [0.12, 0.63], l_wrist: [0.11, 0.47], r_wrist: [0.13, 0.47],
};
const S_SQUAT_PICK = {
  ...S_STAND, l_hip: [-0.08, 0.28], r_hip: [-0.07, 0.28], l_knee: [0.12, 0.25], r_knee: [0.13, 0.25],
  l_shoulder: [0.1, 0.5], r_shoulder: [0.11, 0.5], head: [0.18, 0.58],
  l_elbow: [0.16, 0.3], r_elbow: [0.17, 0.3], l_wrist: [0.2, 0.08], r_wrist: [0.21, 0.08],
};

function translate(pose, dx, dy) {
  const out = {};
  for (const j of JOINTS) out[j] = [pose[j][0] + dx, pose[j][1] + dy];
  return out;
}

// Per action: key poses along the movement path, props drawn with the character,
// and whether the grade is driven by hold duration rather than reach.
const ACTION_PATHS = {
  arm_raise: { path: [F_STAND, F_ARMS_SHOULDER, F_ARMS_HEAD_BENT, F_ARMS_UP], props: [] },
  head_elevation: { path: [S_LIE, S_HEAD_UP], props: ['mat'], duration: true },
  leg_raise: { path: [S_LIE, S_LEG_UP], props: ['mat', 'target'] },
  supine_to_sit: { path: [S_LIE, S_HALF_SIT, S_SIT_FLOOR], props: ['mat'] },
  floor_rise: { path: [S_KNEEL, S_HALF_KNEEL, translate(S_STAND, 0.12, 0)], props: ['mat'] },
  chair_rise: { path: [S_SIT_CHAIR, S_CHAIR_LEAN, translate(S_STAND, 0.12, 0)], props: ['chair'] },
  stool_step: { path: [S_STAND, S_STEP1, translate(S_STAND, 0.22, 0.15)], props: ['stool'] },
  pick_up_object: { path: [S_STAND, S_SQUAT_PICK], props: ['object'] },
};

function makeClip(action, grade) {
  const { maxGrade } = CMAS_ACTIONS[action];
  const def = ACTION_PATHS[action];
  const q = maxGrade === 0 ? 1 : grade / maxGrade; // quality in [0,1]
  return {
    id: `${action}_g${grade}`,
    action,
    grade,
    path: def.path,
    props: def.props,
    // how far along the movement path the character gets
    reach: def.duration ? (grade === 0 ? 0.15 : 1) : Math.max(0.15, q),
    // fraction of the cycle spent holding the reached pose
    hold: def.duration ? 0.05 + 0.5 * q : 0.25,
    // fraction of the cycle spent moving (lower grades move slower)
    move: 0.45 - 0.2 * q,
    tremor: 0.012 * (1 - q),
  };
}

export function buildAnimationLibrary() {
  const lib = {};
  for (const action of Object.keys(ACTION_PATHS)) {
    for (const g of gradesFor(action)) lib[`${action}_g${g}`] = makeClip(action, g);
  }
  return lib;
}

export const ANIMATION_LIBRARY = buildAnimationLibrary();

/** tool_1 match: retrieve the virtual_motion clip for the predicted grade. */
export function matchAnimation(action, grade, library = ANIMATION_LIBRARY) {
  const clip = library[`${action}_g${grade}`];
  if (!clip) throw new Error(`No animation for ${action} grade ${grade}`);
  return clip;
}

const smooth = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, t) => a + (b - a) * t;

function poseAlongPath(path, p) {
  const s = Math.min(Math.max(p, 0), 1) * (path.length - 1);
  const i = Math.min(Math.floor(s), path.length - 2);
  const t = s - i;
  const out = {};
  for (const j of JOINTS) out[j] = [lerp(path[i][j][0], path[i + 1][j][0], t), lerp(path[i][j][1], path[i + 1][j][1], t)];
  return out;
}

/** Character pose for a clip at cycle phase in [0,1): rest → move → hold → return. */
export function poseAt(clip, phase) {
  const rest = 0.08;
  const back = 0.15;
  let progress;
  const ph = ((phase % 1) + 1) % 1;
  const moveEnd = rest + clip.move;
  const holdEnd = Math.min(moveEnd + clip.hold, 1 - back);
  if (ph < rest) progress = 0;
  else if (ph < moveEnd) progress = smooth((ph - rest) / clip.move) * clip.reach;
  else if (ph < holdEnd) progress = clip.reach;
  else if (ph < holdEnd + back) progress = (1 - smooth((ph - holdEnd) / back)) * clip.reach;
  else progress = 0;
  const pose = poseAlongPath(clip.path, progress);
  if (clip.tremor > 0 && progress > 0) {
    JOINTS.forEach((j, k) => {
      pose[j][0] += clip.tremor * Math.sin(ph * 90 + k * 1.7);
      pose[j][1] += clip.tremor * Math.cos(ph * 77 + k * 2.3);
    });
  }
  return pose;
}
