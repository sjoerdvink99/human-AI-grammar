// Demo data: synthetic joint-position recordings of a forward shoulder-flexion exercise
// ("raise the arm forward as high as you can, then lower it").

import { MOTION_COLUMNS } from './kinematics.mjs';

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const NORMAL = { flex: 160, elbowBend: 176, submoves: 0, tremor: 0.002, duration: 3.2, lean: 2, tilt: 1, hike: 0.008 };

/** Joint positions for one side, sampled at fps. */
export function synthesizeMotion(params, seed = 1, fps = 30) {
  const p = { ...NORMAL, ...params };
  const rand = rng(seed);
  const gauss = () => (rand() + rand() + rand() - 1.5) * 0.8;
  const n = Math.round(p.duration * fps);
  const rows = [];
  const d2r = Math.PI / 180;
  const subPhase = rand() * Math.PI;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    const u = t / p.duration;
    // Out-and-back minimum-jerk-like profile, perturbed by sub-movements (velocity peaks).
    let s = Math.sin(Math.PI * u) ** 2;
    if (p.submoves > 0) s += 0.09 * Math.sin(2 * Math.PI * (p.submoves + 1) * u + subPhase) * Math.sin(Math.PI * u);
    s = Math.max(0, Math.min(1.05, s));
    const theta = p.flex * s * d2r;
    const elbowFlex = (180 - p.elbowBend) * s * d2r;
    const lean = p.lean * s * d2r;
    const tilt = p.tilt * s * d2r;
    const base = [0, 1.0, 0];
    const trunkDir = [Math.sin(tilt), Math.cos(lean) * Math.cos(tilt), Math.sin(lean)];
    const spineShoulder = base.map((b, k) => b + 0.5 * trunkDir[k]);
    const head = spineShoulder.map((v, k) => v + 0.22 * trunkDir[k]);
    const shoulder = [spineShoulder[0] + 0.18, spineShoulder[1] + p.hike * s, spineShoulder[2]];
    const upper = [0, -Math.cos(theta - lean), Math.sin(theta - lean)];
    const elbow = shoulder.map((v, k) => v + 0.3 * upper[k]);
    const fa = theta - lean + elbowFlex;
    const fore = [0, -Math.cos(fa), Math.sin(fa)];
    const wrist = elbow.map((v, k) => v + 0.27 * fore[k]);
    const jitter = (pt, amp) => pt.map((v) => v + gauss() * amp);
    const pts = [jitter(head, 0.002), jitter(spineShoulder, 0.002), jitter(base, 0.001), jitter(shoulder, 0.002), jitter(elbow, p.tremor), jitter(wrist, p.tremor * 1.3)];
    rows.push([Number(t.toFixed(4)), ...pts.flat().map((v) => Number(v.toFixed(4)))]);
  }
  return { fps, columns: [...MOTION_COLUMNS], rows };
}

/** Impairment parameters from per-dimension severities in [0,1] (0 = healthy). */
export function impairedParams(sev) {
  return {
    flex: 160 - 110 * sev.rom,
    elbowBend: 176 - 50 * sev.rom,
    submoves: Math.round(4 * sev.smooth),
    tremor: 0.002 + 0.006 * sev.smooth,
    duration: 3.2 + 2.5 * sev.smooth,
    lean: 2 + 22 * sev.comp,
    tilt: 1 + 10 * sev.comp,
    hike: 0.008 + 0.06 * sev.comp,
  };
}

const rate = (sev) => (sev < 0.3 ? 2 : sev < 0.65 ? 1 : 0);

/** training_motions + training_annotations (therapist scores 0–2 per dimension). */
export function demoTrainingSet(count = 30, seed = 7) {
  const rand = rng(seed);
  const motions = [];
  const annotations = { columns: ['recording_id', 'range_of_motion', 'smoothness', 'compensation'], rows: [] };
  for (let i = 0; i < count; i++) {
    const overall = rand();
    const sev = {
      rom: Math.min(1, Math.max(0, overall + (rand() - 0.5) * 0.5)),
      smooth: Math.min(1, Math.max(0, overall + (rand() - 0.5) * 0.5)),
      comp: Math.min(1, Math.max(0, overall + (rand() - 0.5) * 0.5)),
    };
    const id = `R${String(i + 1).padStart(2, '0')}`;
    motions.push({ recording_id: id, side: 'affected', motion: synthesizeMotion(impairedParams(sev), seed * 1000 + i * 2) });
    motions.push({ recording_id: id, side: 'unaffected', motion: synthesizeMotion(impairedParams({ rom: 0.03 * rand(), smooth: 0.03 * rand(), comp: 0.03 * rand() }), seed * 1000 + i * 2 + 1) });
    // Annotation noise: therapists occasionally disagree by one point near the boundaries.
    const noisy = (s) => Math.min(1, Math.max(0, s + (rand() - 0.5) * 0.12));
    annotations.rows.push([id, rate(noisy(sev.rom)), rate(noisy(sev.smooth)), rate(noisy(sev.comp))]);
  }
  return { motions, annotations };
}

export const DEMO_PATIENTS = [
  { name: 'Patient A', affected_side: 'left', sev: { rom: 0.15, smooth: 0.2, comp: 0.1 }, seed: 101 },
  { name: 'Patient B', affected_side: 'right', sev: { rom: 0.5, smooth: 0.45, comp: 0.6 }, seed: 202 },
  { name: 'Patient C', affected_side: 'left', sev: { rom: 0.85, smooth: 0.7, comp: 0.9 }, seed: 303 },
];

export function demoPatientMotions(def) {
  return {
    affected_motion: synthesizeMotion(impairedParams(def.sev), def.seed),
    unaffected_motion: synthesizeMotion(impairedParams({ rom: 0.02, smooth: 0.02, comp: 0.02 }), def.seed + 1),
  };
}
