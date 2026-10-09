// animation_library_1: artifact visual collection.
// Side-view stick-figure animations, one per (CMAS action, grade). A grade's animation performs
// the item's movement up to the extent that grade represents.
import { CMAS_ACTIONS, type MotionArchetype } from './cmas';

export type FigJoint =
  | 'head' | 'neck' | 'shoulder' | 'elbow' | 'wrist' | 'elbow2' | 'wrist2'
  | 'hip' | 'knee' | 'ankle' | 'knee2' | 'ankle2';
/** x: forward, y: up from the ground, units = standing body height */
export type FigPose = Record<FigJoint, [number, number]>;

export const FIG_BONES: [FigJoint, FigJoint][] = [
  ['head', 'neck'], ['neck', 'shoulder'], ['shoulder', 'elbow'], ['elbow', 'wrist'],
  ['shoulder', 'elbow2'], ['elbow2', 'wrist2'], ['shoulder', 'hip'],
  ['hip', 'knee'], ['knee', 'ankle'], ['hip', 'knee2'], ['knee2', 'ankle2'],
];

export type Prop = 'chair' | 'step' | 'object' | 'mat' | 'target';

export interface Animation {
  id: string;
  actionId: string;
  grade: number;
  title: string;
  duration: number; // seconds per loop
  /** keyframes at normalized times 0..1 */
  keys: { t: number; pose: FigPose }[];
  props: Prop[];
}

const P = (o: Partial<FigPose>, base: FigPose): FigPose => ({ ...base, ...o });

const STAND: FigPose = {
  head: [0, 0.93], neck: [0, 0.84], shoulder: [0, 0.8], elbow: [0.02, 0.63], wrist: [0.03, 0.47],
  elbow2: [-0.02, 0.63], wrist2: [-0.03, 0.47], hip: [0, 0.5], knee: [0.01, 0.27], ankle: [0, 0.03],
  knee2: [-0.01, 0.27], ankle2: [0, 0.03],
};
const SUPINE: FigPose = {
  head: [-0.44, 0.09], neck: [-0.35, 0.07], shoulder: [-0.31, 0.07], elbow: [-0.15, 0.05], wrist: [-0.01, 0.05],
  elbow2: [-0.15, 0.06], wrist2: [-0.01, 0.06], hip: [0, 0.07], knee: [0.23, 0.06], ankle: [0.47, 0.05],
  knee2: [0.23, 0.07], ankle2: [0.47, 0.06],
};
const LONG_SIT: FigPose = {
  head: [-0.04, 0.5], neck: [-0.04, 0.42], shoulder: [-0.04, 0.38], elbow: [0.05, 0.23], wrist: [0.16, 0.14],
  elbow2: [0.04, 0.23], wrist2: [0.15, 0.14], hip: [-0.02, 0.07], knee: [0.22, 0.07], ankle: [0.46, 0.05],
  knee2: [0.22, 0.08], ankle2: [0.46, 0.06],
};
const CHAIR_SIT: FigPose = {
  head: [-0.04, 0.72], neck: [-0.04, 0.63], shoulder: [-0.04, 0.6], elbow: [0.04, 0.44], wrist: [0.17, 0.4],
  elbow2: [0.03, 0.44], wrist2: [0.16, 0.4], hip: [-0.06, 0.3], knee: [0.18, 0.3], ankle: [0.18, 0.03],
  knee2: [0.18, 0.31], ankle2: [0.17, 0.03],
};
const ALL_FOURS: FigPose = {
  head: [0.32, 0.36], neck: [0.24, 0.31], shoulder: [0.18, 0.29], elbow: [0.18, 0.15], wrist: [0.18, 0.02],
  elbow2: [0.19, 0.15], wrist2: [0.19, 0.02], hip: [-0.2, 0.29], knee: [-0.2, 0.03], ankle: [-0.45, 0.03],
  knee2: [-0.19, 0.03], ankle2: [-0.44, 0.03],
};
const KNEEL: FigPose = {
  head: [0.0, 0.68], neck: [0.0, 0.6], shoulder: [0.0, 0.56], elbow: [0.04, 0.42], wrist: [0.06, 0.29],
  elbow2: [0.03, 0.42], wrist2: [0.05, 0.29], hip: [-0.02, 0.29], knee: [-0.02, 0.03], ankle: [-0.27, 0.03],
  knee2: [0.2, 0.29], ankle2: [0.2, 0.03],
};

type Arche = { peak: FigPose[]; start: FigPose; props: Prop[]; hold?: boolean };

const ARCHETYPES: Record<MotionArchetype, Arche> = {
  head_lift: { start: SUPINE, peak: [P({ head: [-0.38, 0.22], neck: [-0.33, 0.13] }, SUPINE)], props: ['mat'], hold: true },
  leg_touch: { start: SUPINE, peak: [P({ knee2: [0.17, 0.2], ankle2: [0.3, 0.42] }, SUPINE)], props: ['mat', 'target'] },
  leg_lift: { start: SUPINE, peak: [P({ knee2: [0.21, 0.14], ankle2: [0.42, 0.24] }, SUPINE)], props: ['mat'], hold: true },
  roll: {
    start: SUPINE,
    peak: [
      P({ shoulder: [-0.3, 0.14], elbow: [-0.2, 0.2], wrist: [-0.06, 0.18], hip: [0, 0.1], knee2: [0.2, 0.15] }, SUPINE),
      P({ head: [-0.44, 0.12], wrist: [-0.25, 0.03], elbow: [-0.32, 0.03], wrist2: [-0.25, 0.04], elbow2: [-0.32, 0.04] }, SUPINE),
    ],
    props: ['mat'],
  },
  situp: { start: SUPINE, peak: [P({ wrist: [0.22, 0.2], wrist2: [0.22, 0.2], elbow: [0.08, 0.27], elbow2: [0.08, 0.27] }, LONG_SIT)], props: ['mat'] },
  supine_sit: { start: SUPINE, peak: [P({ shoulder: [-0.22, 0.2], head: [-0.32, 0.27], neck: [-0.26, 0.22], elbow: [-0.2, 0.06], wrist: [-0.1, 0.04] }, SUPINE), LONG_SIT], props: ['mat'] },
  arm_raise: { start: STAND, peak: [P({ elbow: [0.03, 0.97], wrist: [0.04, 1.14], elbow2: [0.01, 0.97], wrist2: [0.02, 1.14] }, STAND)], props: [] },
  arm_hold: { start: STAND, peak: [P({ elbow: [0.17, 0.81], wrist: [0.34, 0.82], elbow2: [0.16, 0.8], wrist2: [0.33, 0.81] }, STAND)], props: [], hold: true },
  floor_sit: { start: STAND, peak: [KNEEL, P({ hip: [-0.02, 0.07] }, LONG_SIT)], props: ['mat'] },
  all_fours: { start: KNEEL, peak: [ALL_FOURS, P({ knee2: [-0.42, 0.25], ankle2: [-0.68, 0.3] }, ALL_FOURS)], props: ['mat'] },
  floor_rise: { start: LONG_SIT, peak: [KNEEL, STAND], props: ['mat'] },
  chair_rise: { start: CHAIR_SIT, peak: [STAND], props: ['chair'] },
  step: {
    start: STAND,
    peak: [
      P({ knee2: [0.15, 0.42], ankle2: [0.2, 0.19] }, STAND),
      P({ head: [0.2, 1.1], neck: [0.2, 1.01], shoulder: [0.2, 0.97], elbow: [0.22, 0.8], wrist: [0.23, 0.64], elbow2: [0.18, 0.8], wrist2: [0.17, 0.64], hip: [0.2, 0.67], knee: [0.2, 0.44], ankle: [0.2, 0.19], knee2: [0.2, 0.44], ankle2: [0.2, 0.19] }, STAND),
    ],
    props: ['step'],
  },
  pick_up: {
    start: STAND,
    peak: [P({ head: [0.28, 0.48], neck: [0.22, 0.45], shoulder: [0.19, 0.43], elbow: [0.24, 0.24], wrist: [0.27, 0.05], elbow2: [0.22, 0.25], wrist2: [0.25, 0.07], hip: [-0.08, 0.37], knee: [0.08, 0.2], knee2: [0.07, 0.2] }, STAND)],
    props: ['object'],
  },
};

export function lerpPose(a: FigPose, b: FigPose, f: number): FigPose {
  const out = {} as FigPose;
  for (const k of Object.keys(a) as FigJoint[]) {
    out[k] = [a[k][0] + (b[k][0] - a[k][0]) * f, a[k][1] + (b[k][1] - a[k][1]) * f];
  }
  return out;
}

/** Poses along start → peak[0] → peak[1] … reached up to fraction `extent` of the full path. */
function pathTo(arche: Arche, extent: number): FigPose[] {
  const chain = [arche.start, ...arche.peak];
  const segs = chain.length - 1;
  const pos = Math.max(0, Math.min(1, extent)) * segs;
  const out: FigPose[] = [arche.start];
  for (let i = 0; i < segs; i++) {
    if (pos >= i + 1) out.push(chain[i + 1]);
    else {
      out.push(lerpPose(chain[i], chain[i + 1], pos - i));
      break;
    }
  }
  return out;
}

function buildAnimation(actionId: string, grade: number, maxGrade: number, archetype: MotionArchetype, actionName: string): Animation {
  const arche = ARCHETYPES[archetype];
  // grade 0 = a failed attempt (small movement), max grade = complete movement
  const extent = grade === 0 ? 0.15 : 0.25 + 0.75 * (grade / maxGrade);
  const path = pathTo(arche, arche.hold ? (grade === 0 ? 0.15 : 1) : extent);
  // for duration items the movement is complete but the hold time scales with the grade
  const holdFrac = arche.hold ? 0.1 + 0.5 * (grade / maxGrade) : 0.15;
  const struggle = 1 - grade / maxGrade; // slower, shakier for lower grades
  const moveFrac = (1 - holdFrac) / 2;
  const keys: Animation['keys'] = [];
  path.forEach((pose, i) => keys.push({ t: (moveFrac * i) / Math.max(1, path.length - 1), pose }));
  const peak = path[path.length - 1];
  if (struggle > 0.3 && !arche.hold) {
    keys.push({ t: moveFrac + holdFrac * 0.5, pose: lerpPose(peak, path[Math.max(0, path.length - 2)], 0.25) });
  }
  keys.push({ t: moveFrac + holdFrac, pose: peak });
  keys.push({ t: 1, pose: arche.start });
  keys.sort((a, b) => a.t - b.t);
  return {
    id: `${actionId}__g${grade}`,
    actionId,
    grade,
    title: `${actionName} — grade ${grade}`,
    duration: 3 + struggle * 3,
    keys,
    props: arche.props,
  };
}

export const ANIMATION_LIBRARY: Animation[] = CMAS_ACTIONS.flatMap((a) =>
  Array.from({ length: a.maxGrade + 1 }, (_, grade) => buildAnimation(a.id, grade, a.maxGrade, a.archetype, a.name)),
);

export function getAnimation(id: string): Animation | undefined {
  return ANIMATION_LIBRARY.find((x) => x.id === id);
}

/** Interpolated pose at normalized loop time u in [0,1). */
export function poseAt(anim: Animation, u: number): FigPose {
  const keys = anim.keys;
  if (u <= keys[0].t) return keys[0].pose;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (u >= a.t && u <= b.t) {
      const f = b.t === a.t ? 1 : (u - a.t) / (b.t - a.t);
      const eased = f * f * (3 - 2 * f);
      return lerpPose(a.pose, b.pose, eased);
    }
  }
  return keys[keys.length - 1].pose;
}
