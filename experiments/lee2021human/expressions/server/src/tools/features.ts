// [tool_1 extract] — kinematic feature extraction from joint trajectories.
import { FEATURES, FeatureTable, FeatureVector, Joint, Motion, TrainingSession, Vec3 } from "../types.ts";

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const angle = (a: Vec3, b: Vec3) => {
  const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (norm(a) * norm(b) || 1);
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
};

function smooth(xs: Vec3[], w = 7): Vec3[] {
  const h = Math.floor(w / 2);
  return xs.map((_, i) => {
    const acc: Vec3 = [0, 0, 0];
    let n = 0;
    for (let k = Math.max(0, i - h); k <= Math.min(xs.length - 1, i + h); k++) {
      acc[0] += xs[k][0];
      acc[1] += xs[k][1];
      acc[2] += xs[k][2];
      n++;
    }
    return [acc[0] / n, acc[1] / n, acc[2] / n];
  });
}

export function extractFeatures(motion: Motion): FeatureVector {
  const s = motion.side;
  const F = motion.frames;
  if (F.length < 10) throw new Error("Motion needs at least 10 frames");
  const dt = 1 / motion.fps;
  const j = (f: Record<Joint, Vec3>, name: string) => f[`${name}_${s}` as Joint];

  // Range of motion
  let maxElev = -Infinity;
  let peakIdx = 0;
  F.forEach((f, i) => {
    const e = angle(sub(j(f, "elbow"), j(f, "shoulder")), [0, -1, 0]);
    if (e > maxElev) {
      maxElev = e;
      peakIdx = i;
    }
  });
  const pf = F[peakIdx];
  const elbowAngle = angle(sub(j(pf, "shoulder"), j(pf, "elbow")), sub(j(pf, "wrist"), j(pf, "elbow")));
  const shoulderRestY = j(F[0], "shoulder")[1];
  const handHeight = Math.max(...F.map((f) => j(f, "wrist")[1])) - shoulderRestY;

  // Compensation
  const trunkTilt = Math.max(...F.map((f) => angle(sub(f.spine_shoulder, f.spine_base), [0, 1, 0])));
  const rel0 = j(F[0], "shoulder")[1] - F[0].spine_shoulder[1];
  const hike = Math.max(...F.map((f) => j(f, "shoulder")[1] - f.spine_shoulder[1] - rel0));

  // Smoothness (wrist)
  const wrist = smooth(F.map((f) => j(f, "wrist")));
  const vel = wrist.slice(1).map((p, i) => scaleV(sub(p, wrist[i]), 1 / dt));
  const speed = smooth(vel, 5).map(norm);
  const vmax = Math.max(...speed);
  const peaks: number[] = [];
  for (let i = 1; i < speed.length - 1; i++) {
    if (speed[i] > speed[i - 1] && speed[i] >= speed[i + 1] && speed[i] > 0.2 * vmax) {
      if (peaks.length && i - peaks[peaks.length - 1] < 4) continue;
      peaks.push(i);
    }
  }
  const acc = vel.slice(1).map((v, i) => scaleV(sub(v, vel[i]), 1 / dt));
  const jerk = smooth(acc, 5).slice(1).map((a, i) => norm(scaleV(sub(a, acc[i]), 1 / dt)));
  const moving = speed.filter((v) => v > 0.1 * vmax).length * dt;
  const T = Math.max(moving, dt);
  const path = vel.reduce((sum, v) => sum + norm(v) * dt, 0);
  const maxDist = Math.max(...wrist.map((p) => norm(sub(p, wrist[0]))));
  const jerkInt = jerk.reduce((sum, x) => sum + x * x * dt, 0);
  const dimless = (jerkInt * T ** 5) / Math.max(path, 1e-3) ** 2;

  const v: FeatureVector = {
    max_arm_elevation: maxElev,
    elbow_angle_at_peak: elbowAngle,
    hand_height_max: handHeight * 100,
    trunk_tilt_max: trunkTilt,
    shoulder_elevation_max: Math.max(0, hike * 100),
    velocity_peaks: peaks.length,
    normalized_jerk: Math.log10(Math.max(dimless, 1e-9)),
    movement_time: moving,
    path_ratio: path / Math.max(2 * maxDist, 1e-3),
  };
  for (const k of FEATURES) v[k] = +v[k].toFixed(3);
  return v;
}

function scaleV(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/** Columns of the training feature table: affected values and affected − unaffected differences. */
export const TRAINING_COLUMNS = [...FEATURES.map((f) => `a_${f}`), ...FEATURES.map((f) => `d_${f}`)];

export function featureRow(affected: FeatureVector, unaffected: FeatureVector): number[] {
  return [...FEATURES.map((f) => affected[f]), ...FEATURES.map((f) => +(affected[f] - unaffected[f]).toFixed(3))];
}

/** Process 1 [tool_1 extract]: training_motions → training_features. */
export function extractTrainingFeatures(sessions: TrainingSession[]): FeatureTable {
  const rows = sessions.map((s) => ({
    session_id: s.session_id,
    values: featureRow(extractFeatures(s.affected_motion), extractFeatures(s.unaffected_motion)),
  }));
  const m = TRAINING_COLUMNS.length;
  const mean = Array.from({ length: m }, (_, c) => rows.reduce((a, r) => a + r.values[c], 0) / Math.max(rows.length, 1));
  const std = Array.from({ length: m }, (_, c) => {
    const v = rows.reduce((a, r) => a + (r.values[c] - mean[c]) ** 2, 0) / Math.max(rows.length - 1, 1);
    return Math.sqrt(v) || 1;
  });
  return { columns: TRAINING_COLUMNS, rows, mean: mean.map((x) => +x.toFixed(4)), std: std.map((x) => +x.toFixed(4)) };
}
