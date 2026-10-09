// Deterministic synthetic motion data, used because the design ships no dataset.
// Produces Kinect-style 3D joint trajectories for one arm exercise.
import { DIMENSIONS, Exercise, Joint, Motion, QualityLabel, Side, TrainingAnnotation, TrainingSession, Vec3 } from "../types.ts";

export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => {
    const u = Math.max(next(), 1e-9);
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return { next, gauss, range: (lo: number, hi: number) => lo + (hi - lo) * next() };
}

export interface MotionParams {
  exercise: Exercise;
  side: Side;
  rom: number; // 1 = full healthy range
  jerkiness: number; // 0 = smooth, 1 = many sub-movements
  compensation: number; // 0 = none, 1 = strong trunk lean and shoulder hiking
  elbowBend: number; // degrees of elbow flexion at peak
  duration: number; // seconds
  seed: number;
}

const minJerk = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return 10 * c ** 3 - 15 * c ** 4 + 6 * c ** 5;
};
const rad = (d: number) => (d * Math.PI) / 180;
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

export function generateMotion(p: MotionParams): Motion {
  const r = rng(p.seed);
  const fps = 30;
  const n = Math.round(p.duration * fps);
  const alphaRest = 10;
  const alphaMax = (p.exercise === "forward_reach" ? 150 : 130) * p.rom;
  const sgn = p.side === "right" ? 1 : -1;
  const subFreq = 3 + Math.floor(r.next() * 3);
  const phase = r.next() * Math.PI;
  const frames: Record<Joint, Vec3>[] = [];
  const armDir = (alpha: number): Vec3 =>
    p.exercise === "forward_reach"
      ? [0, -Math.cos(rad(alpha)), Math.sin(rad(alpha))]
      : [sgn * Math.sin(rad(alpha)), -Math.cos(rad(alpha)), 0];
  for (let i = 0; i < n; i++) {
    const tau = i / (n - 1);
    let profile = tau < 0.45 ? minJerk(tau / 0.45) : tau < 0.55 ? 1 : 1 - minJerk((tau - 0.55) / 0.45);
    // Sub-movements: velocity fluctuations that add peaks to the speed profile.
    profile += p.jerkiness * 0.09 * Math.sin(2 * Math.PI * subFreq * tau + phase) * Math.sin(Math.PI * tau);
    const alpha = alphaRest + (alphaMax - alphaRest) * profile;
    const theta = rad(p.compensation * 20 * Math.max(0, profile));
    const hike = p.compensation * 0.07 * Math.max(0, profile);
    const trunk: Vec3 =
      p.exercise === "forward_reach"
        ? [0, Math.cos(theta), -Math.sin(theta)]
        : [-sgn * Math.sin(theta), Math.cos(theta), 0];
    const base: Vec3 = [0, 0.95, 0];
    const spineShoulder = add(base, scale(trunk, 0.5));
    const head = add(spineShoulder, scale(trunk, 0.25));
    const right: Vec3 = add(spineShoulder, [0.18, sgn === 1 ? hike : 0, 0]);
    const left: Vec3 = add(spineShoulder, [-0.18, sgn === -1 ? hike : 0, 0]);
    const bend = 5 + (p.elbowBend - 5) * Math.max(0, profile);
    const activeShoulder = sgn === 1 ? right : left;
    const passiveShoulder = sgn === 1 ? left : right;
    const aElbow = add(activeShoulder, scale(armDir(alpha), 0.3));
    const aWrist = add(aElbow, scale(armDir(alpha + bend), 0.27));
    const passiveDir: Vec3 = [-sgn * Math.sin(rad(8)), -Math.cos(rad(8)), 0];
    const pElbow = add(passiveShoulder, scale(passiveDir, 0.3));
    const pWrist = add(pElbow, scale(passiveDir, 0.27));
    const frame = {
      head,
      spine_shoulder: spineShoulder,
      spine_base: base,
      shoulder_left: sgn === 1 ? passiveShoulder : activeShoulder,
      elbow_left: sgn === 1 ? pElbow : aElbow,
      wrist_left: sgn === 1 ? pWrist : aWrist,
      shoulder_right: sgn === 1 ? activeShoulder : passiveShoulder,
      elbow_right: sgn === 1 ? aElbow : pElbow,
      wrist_right: sgn === 1 ? aWrist : pWrist,
    } as Record<Joint, Vec3>;
    for (const j of Object.keys(frame) as Joint[]) {
      frame[j] = frame[j].map((v) => +(v + r.gauss() * 0.002).toFixed(4)) as Vec3;
    }
    frames.push(frame);
  }
  return { side: p.side, fps, frames };
}

/** Latent impairment of one session, from which labels are derived. */
export interface Impairment {
  rom: number;
  jerkiness: number;
  compensation: number;
}

export function labelsFor(imp: Impairment): Record<(typeof DIMENSIONS)[number], QualityLabel> {
  return {
    range_of_motion: imp.rom < 0.8 ? "impaired" : "normal",
    smoothness: imp.jerkiness > 0.4 ? "impaired" : "normal",
    compensation: imp.compensation > 0.4 ? "impaired" : "normal",
  };
}

export function sessionMotions(exercise: Exercise, affectedSide: Side, imp: Impairment, seed: number) {
  const r = rng(seed);
  const affected_motion = generateMotion({
    exercise,
    side: affectedSide,
    rom: imp.rom,
    jerkiness: imp.jerkiness,
    compensation: imp.compensation,
    elbowBend: 5 + (1 - imp.rom) * 60 + r.range(0, 8),
    duration: 3.5 + (1 - imp.rom) * 2 + imp.jerkiness * 1.5 + r.range(0, 0.6),
    seed: seed * 7 + 1,
  });
  const unaffected_motion = generateMotion({
    exercise,
    side: affectedSide === "left" ? "right" : "left",
    rom: r.range(0.95, 1.03),
    jerkiness: r.range(0, 0.12),
    compensation: r.range(0, 0.1),
    elbowBend: 5 + r.range(0, 6),
    duration: 3.4 + r.range(0, 0.5),
    seed: seed * 7 + 2,
  });
  return { affected_motion, unaffected_motion };
}

/** Demo (training_motions_1 + training_annotations_1). */
export function generateTrainingSet(n = 30, seed = 42): { sessions: TrainingSession[]; annotations: TrainingAnnotation[] } {
  const r = rng(seed);
  const sessions: TrainingSession[] = [];
  const annotations: TrainingAnnotation[] = [];
  for (let i = 0; i < n; i++) {
    const imp: Impairment = {
      rom: r.next() < 0.5 ? r.range(0.45, 0.78) : r.range(0.82, 1.02),
      jerkiness: r.next() < 0.5 ? r.range(0.45, 1) : r.range(0, 0.35),
      compensation: r.next() < 0.5 ? r.range(0.45, 1) : r.range(0, 0.35),
    };
    const exercise: Exercise = r.next() < 0.5 ? "forward_reach" : "lateral_raise";
    const side: Side = r.next() < 0.5 ? "left" : "right";
    const id = `T${String(i + 1).padStart(2, "0")}`;
    sessions.push({ session_id: id, exercise, ...sessionMotions(exercise, side, imp, seed * 1000 + i) });
    const labels = labelsFor(imp);
    // A little annotation noise, as with real therapist labels.
    for (const d of DIMENSIONS) if (r.next() < 0.04) labels[d] = labels[d] === "normal" ? "impaired" : "normal";
    annotations.push({ session_id: id, ...labels });
  }
  return { sessions, annotations };
}

export const DEMO_PATIENTS: { patient: string; exercise: Exercise; side: Side; imp: Impairment; seed: number }[] = [
  { patient: "Patient A", exercise: "forward_reach", side: "left", imp: { rom: 0.62, jerkiness: 0.7, compensation: 0.75 }, seed: 901 },
  { patient: "Patient B", exercise: "forward_reach", side: "right", imp: { rom: 0.9, jerkiness: 0.2, compensation: 0.55 }, seed: 902 },
  { patient: "Patient C", exercise: "lateral_raise", side: "right", imp: { rom: 0.74, jerkiness: 0.3, compensation: 0.2 }, seed: 903 },
  { patient: "Patient D", exercise: "lateral_raise", side: "left", imp: { rom: 0.97, jerkiness: 0.1, compensation: 0.1 }, seed: 904 },
  { patient: "Patient E", exercise: "forward_reach", side: "right", imp: { rom: 0.81, jerkiness: 0.42, compensation: 0.38 }, seed: 905 },
];
