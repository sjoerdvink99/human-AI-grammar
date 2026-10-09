// Processes 7–9: multi-camera direction (cameras*, object_events*, heat_values*, hot_object, active_camera, producer_rules).
import type { CameraRecord, Vec3 } from './state';
import type { ObjectEvent } from './scene';

/** cameras: artifact record (one item of the collection) */
export interface CameraRig extends CameraRecord {
  id: string;
  name: string;
}

export const DEFAULT_RIGS: CameraRig[] = [
  { id: 'cam1', name: 'Cam 1 · North', position: [0, 3.2, -9.3], target: [0, 1, 0], fov: 45, roll: 0 },
  { id: 'cam2', name: 'Cam 2 · East', position: [9.3, 2.4, 0.5], target: [0, 1, 0], fov: 45, roll: 0 },
  { id: 'cam3', name: 'Cam 3 · South', position: [0.5, 1.9, 9.3], target: [0, 1, 0], fov: 45, roll: 0 },
  { id: 'cam4', name: 'Cam 4 · Crane', position: [-7, 7.5, 7], target: [0, 0.5, 0], fov: 55, roll: 0 },
];

/** Process 7, [tool_1 assign]: object_events* -> heat_values* (exponentially decaying sum). */
export function assignHeat(events: ObjectEvent[], now: number, halfLife = 3): Record<string, number> {
  const heat: Record<string, number> = {};
  const k = Math.LN2 / halfLife;
  for (const e of events) {
    const age = now - e.t;
    if (age < 0 || age > halfLife * 8) continue;
    heat[e.objectId] = (heat[e.objectId] ?? 0) + e.weight * Math.exp(-k * age);
  }
  return heat;
}

/** hot_object: selection record */
export interface HotObject {
  objectId: string;
  heat: number;
}

/** Process 7, [tool_1 select]: heat_values* -> hot_object; switches only if a rival is clearly hotter. */
export function hottest(heat: Record<string, number>, current: HotObject | null, minHeat = 0.4, margin = 1.25): HotObject | null {
  let best: HotObject | null = null;
  for (const [id, h] of Object.entries(heat)) if (!best || h > best.heat) best = { objectId: id, heat: h };
  if (!best || best.heat < minHeat) return current ? { objectId: current.objectId, heat: heat[current.objectId] ?? 0 } : null;
  if (current && current.objectId !== best.objectId) {
    const ch = heat[current.objectId] ?? 0;
    if (best.heat < ch * margin) return { objectId: current.objectId, heat: ch };
  }
  return best;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Process 7, [tool_1 modify]: cameras_1* -> cameras_2* — pan/tilt/zoom every rig onto the hot object. */
export function aimRigs(rigs: CameraRig[], center: Vec3, radius: number): CameraRig[] {
  return rigs.map((r) => {
    const d = len(sub(center, r.position));
    const fov = Math.min(60, Math.max(12, ((2 * Math.atan((radius * 2.2) / d)) * 180) / Math.PI));
    return { ...r, target: [...center] as Vec3, fov };
  });
}

/** Score of a rig for a subject: frontal view + reasonable distance. */
export function rigScore(r: CameraRecord, subjectPos: Vec3, heading: number | undefined) {
  const toCam = norm(sub(r.position, subjectPos));
  const facing: Vec3 = heading === undefined ? toCam : [Math.sin(heading), 0, Math.cos(heading)];
  const frontal = dot([toCam[0], 0, toCam[2]], facing); // 1 = sees the face
  const d = len(sub(r.position, subjectPos));
  const distScore = -Math.abs(d - 7) / 7;
  return frontal + 0.5 * distScore;
}

export interface CutState {
  active: number; // index into rigs  (active_camera)
  since: number; // scene time of last cut
}

/** Process 7, second [tool_1 select]: cameras_2* -> active_camera. */
export function chooseCamera(rigs: CameraRig[], subjectPos: Vec3, heading: number | undefined, state: CutState, now: number, minHold = 2): CutState {
  if (now - state.since < minHold) return state;
  let best = state.active;
  let bestScore = rigScore(rigs[state.active], subjectPos, heading) + 0.15; // continuity bonus
  rigs.forEach((r, i) => {
    const s = rigScore(r, subjectPos, heading);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best === state.active ? state : { active: best, since: now };
}

/** producer_rules: instruction record */
export interface ProducerRules {
  strategy: 'cycle' | 'random' | 'frontal' | 'most-visible';
  subject: string; // object id used by 'frontal'
  minShot: number; // seconds
  maxShot: number; // seconds
  avoidJumpCuts: boolean; // never cut between rigs whose view directions differ < 30°
}

export const DEFAULT_RULES: ProducerRules = { strategy: 'most-visible', subject: 'alice', minShot: 3, maxShot: 8, avoidJumpCuts: true };

export interface SceneThing {
  id: string;
  position: Vec3;
  heading?: number;
}

/** number of things inside a rig's horizontal field of view (16:9). */
export function visibleCount(r: CameraRecord, things: SceneThing[]) {
  const fwd = norm(sub(r.target, r.position));
  const hf = 2 * Math.atan(Math.tan((r.fov * Math.PI) / 360) * (16 / 9));
  return things.filter((t) => dot(norm(sub(t.position, r.position)), fwd) > Math.cos(hf / 2)).length;
}

function viewAngle(a: CameraRecord, b: CameraRecord) {
  const fa = norm(sub(a.target, a.position));
  const fb = norm(sub(b.target, b.position));
  return (Math.acos(Math.max(-1, Math.min(1, dot(fa, fb)))) * 180) / Math.PI;
}

/** Process 9, [tool_1 select]: scene + cameras* + producer_rules -> active_camera. */
export function ruleBasedCut(rigs: CameraRig[], things: SceneThing[], rules: ProducerRules, state: CutState, now: number, rand: () => number = Math.random): CutState {
  const held = now - state.since;
  if (held < rules.minShot) return state;
  const allowed = rigs.map((r, i) => i !== state.active && (!rules.avoidJumpCuts || viewAngle(r, rigs[state.active]) >= 30));
  const candidates = rigs.map((_, i) => i).filter((i) => allowed[i]);
  if (!candidates.length) return state;
  const mustCut = held >= rules.maxShot;
  let pick: number | null = null;
  if (rules.strategy === 'cycle') {
    for (let k = 1; k <= rigs.length; k++) {
      const i = (state.active + k) % rigs.length;
      if (allowed[i]) {
        pick = i;
        break;
      }
    }
    return mustCut && pick !== null ? { active: pick, since: now } : state;
  }
  if (rules.strategy === 'random') {
    pick = candidates[Math.floor(rand() * candidates.length)];
    return mustCut ? { active: pick, since: now } : state;
  }
  const score = (i: number) => {
    if (rules.strategy === 'most-visible') return visibleCount(rigs[i], things);
    const s = things.find((t) => t.id === rules.subject);
    return s ? rigScore(rigs[i], s.position, s.heading) : 0;
  };
  const curScore = score(state.active);
  pick = candidates.reduce((b, i) => (score(i) > score(b) ? i : b), candidates[0]);
  if (score(pick) > curScore + (rules.strategy === 'frontal' ? 0.2 : 0.5) || mustCut) return { active: pick, since: now };
  return state;
}
