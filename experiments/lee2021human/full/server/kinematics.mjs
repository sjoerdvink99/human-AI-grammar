// tool_1 — kinematic feature extraction software.
// A motion is a table: { fps, columns: ['t', 'head_x', ...], rows: [[...], ...] }.

export const JOINTS = ['head', 'spine_shoulder', 'spine_base', 'shoulder', 'elbow', 'wrist'];
export const MOTION_COLUMNS = ['t', ...JOINTS.flatMap((j) => [`${j}_x`, `${j}_y`, `${j}_z`])];
export const DIMENSIONS = ['range_of_motion', 'smoothness', 'compensation'];
export const DIMENSION_LABELS = {
  range_of_motion: 'Range of motion',
  smoothness: 'Smoothness',
  compensation: 'Compensation',
};

// Feature catalog: which quality dimension a feature informs and the default rule a therapist
// would write for it. `basis` says whether the rule compares the affected value itself or
// the affected/unaffected ratio.
export const FEATURES = {
  shoulder_flexion_max: { label: 'Max shoulder flexion', unit: '°', dimension: 'range_of_motion', higherIsBetter: true, defaultRule: { basis: 'ratio', op: '>=', threshold: 0.85 }, inDefaultRules: true },
  hand_height_max: { label: 'Max hand height above shoulder', unit: 'm', dimension: 'range_of_motion', higherIsBetter: true, defaultRule: { basis: 'ratio', op: '>=', threshold: 0.8 }, inDefaultRules: true },
  elbow_extension: { label: 'Elbow angle at peak', unit: '°', dimension: 'range_of_motion', higherIsBetter: true, defaultRule: { basis: 'affected', op: '>=', threshold: 150 }, inDefaultRules: true },
  velocity_peaks: { label: 'Velocity peaks', unit: '', dimension: 'smoothness', higherIsBetter: false, defaultRule: { basis: 'affected', op: '<=', threshold: 2 }, inDefaultRules: true },
  log_jerk: { label: 'Log dimensionless jerk', unit: '', dimension: 'smoothness', higherIsBetter: false, defaultRule: { basis: 'ratio', op: '<=', threshold: 1.3 }, inDefaultRules: true },
  movement_time: { label: 'Movement time', unit: 's', dimension: 'smoothness', higherIsBetter: false, defaultRule: { basis: 'ratio', op: '<=', threshold: 1.5 }, inDefaultRules: false },
  peak_velocity: { label: 'Peak hand velocity', unit: 'm/s', dimension: 'smoothness', higherIsBetter: true, defaultRule: { basis: 'ratio', op: '>=', threshold: 0.7 }, inDefaultRules: false },
  trunk_forward_lean: { label: 'Trunk forward lean', unit: '°', dimension: 'compensation', higherIsBetter: false, defaultRule: { basis: 'affected', op: '<=', threshold: 8 }, inDefaultRules: true },
  trunk_lateral_tilt: { label: 'Trunk lateral tilt', unit: '°', dimension: 'compensation', higherIsBetter: false, defaultRule: { basis: 'affected', op: '<=', threshold: 6 }, inDefaultRules: false },
  shoulder_elevation: { label: 'Shoulder elevation (hiking)', unit: 'm', dimension: 'compensation', higherIsBetter: false, defaultRule: { basis: 'affected', op: '<=', threshold: 0.03 }, inDefaultRules: true },
};
export const FEATURE_NAMES = Object.keys(FEATURES);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const angleDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (norm(a) * norm(b) || 1)))) * 180) / Math.PI;

export function validateMotion(motion) {
  if (!motion || !Array.isArray(motion.columns) || !Array.isArray(motion.rows)) throw new Error('motion must have columns and rows');
  for (const c of MOTION_COLUMNS) if (!motion.columns.includes(c)) throw new Error(`motion is missing column ${c}`);
  if (motion.rows.length < 10) throw new Error('motion needs at least 10 frames');
  return motion;
}

function series(motion) {
  const idx = Object.fromEntries(motion.columns.map((c, i) => [c, i]));
  const t = motion.rows.map((r) => r[idx.t]);
  const joint = (j) => motion.rows.map((r) => [r[idx[`${j}_x`]], r[idx[`${j}_y`]], r[idx[`${j}_z`]]]);
  return { t, ...Object.fromEntries(JOINTS.map((j) => [j, joint(j)])) };
}

function smooth(values, w = 2) {
  return values.map((_, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(values.length - 1, i + w); k++) { s += values[k]; n++; }
    return s / n;
  });
}

function smoothVec(points, w = 2) {
  const cols = [0, 1, 2].map((d) => smooth(points.map((p) => p[d]), w));
  return points.map((_, i) => [cols[0][i], cols[1][i], cols[2][i]]);
}

function derivative(points, t) {
  return points.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(points.length - 1, i + 1);
    const dt = t[b] - t[a] || 1e-6;
    return sub(points[b], points[a]).map((v) => v / dt);
  });
}

/** tool_1 extract: kinematic features of one side's movement. */
export function extractFeatures(motion) {
  validateMotion(motion);
  const s = series(motion);
  const n = s.t.length;
  const wrist = smoothVec(s.wrist, 2);
  const vel = derivative(wrist, s.t);
  const speed = smooth(vel.map(norm), 2);
  const peak = Math.max(...speed);
  const peakIdx = speed.indexOf(peak);

  const flex = s.t.map((_, i) => angleDeg(sub(s.elbow[i], s.shoulder[i]), sub(s.spine_base[i], s.spine_shoulder[i])));
  let topIdx = 0;
  for (let i = 0; i < n; i++) if (s.wrist[i][1] > s.wrist[topIdx][1]) topIdx = i;
  const elbowAt = angleDeg(sub(s.shoulder[topIdx], s.elbow[topIdx]), sub(s.wrist[topIdx], s.elbow[topIdx]));

  const active = speed.map((v) => v > 0.1 * peak);
  const first = active.indexOf(true), last = active.lastIndexOf(true);
  const movementTime = first >= 0 ? s.t[last] - s.t[first] : 0;

  let peaks = 0;
  for (let i = 1; i < n - 1; i++) if (speed[i] > speed[i - 1] && speed[i] >= speed[i + 1] && speed[i] > 0.2 * peak) peaks++;

  // Dimensionless jerk over the active movement, reported as log10.
  const acc = derivative(smoothVec(vel, 2), s.t);
  const jerk = derivative(smoothVec(acc, 2), s.t);
  let jerkInt = 0, pathLen = 0;
  for (let i = Math.max(first, 1); i <= last; i++) {
    const dt = s.t[i] - s.t[i - 1];
    jerkInt += dot(jerk[i], jerk[i]) * dt;
    pathLen += norm(sub(wrist[i], wrist[i - 1]));
  }
  const T = movementTime || 1e-3;
  const dj = (jerkInt * T ** 5) / Math.max(pathLen ** 2, 1e-9);
  const logJerk = Math.log10(Math.max(dj, 1));

  const trunk = s.t.map((_, i) => sub(s.spine_shoulder[i], s.spine_base[i]));
  const sag = trunk.map((v) => (Math.atan2(v[2], v[1]) * 180) / Math.PI);
  const lat = trunk.map((v) => (Math.atan2(Math.abs(v[0]), v[1]) * 180) / Math.PI);
  const shoulderY0 = s.shoulder[0][1];

  const r = (v, d = 3) => Number(v.toFixed(d));
  return {
    shoulder_flexion_max: r(Math.max(...flex), 1),
    hand_height_max: r(Math.max(...s.wrist.map((p) => p[1])) - shoulderY0),
    elbow_extension: r(elbowAt, 1),
    velocity_peaks: peaks,
    log_jerk: r(logJerk, 2),
    movement_time: r(movementTime, 2),
    peak_velocity: r(peak),
    trunk_forward_lean: r(Math.max(...sag.map((a) => a - sag[0])), 1),
    trunk_lateral_tilt: r(Math.max(...lat.map((a) => Math.abs(a - lat[0]))), 1),
    shoulder_elevation: r(Math.max(...s.shoulder.map((p) => p[1] - shoulderY0))),
    _peak_index: peakIdx,
  };
}

export function cleanFeatures(f) {
  const out = {};
  for (const k of FEATURE_NAMES) out[k] = f[k];
  return out;
}

export function ratioOf(affected, unaffected) {
  if (!Number.isFinite(affected) || !Number.isFinite(unaffected) || Math.abs(unaffected) < 1e-6) return null;
  return Number((affected / unaffected).toFixed(3));
}

export function ratios(affected, unaffected) {
  return Object.fromEntries(FEATURE_NAMES.map((k) => [k, ratioOf(affected[k], unaffected[k])]));
}

/** tool_1 extract (process 1): one row per training recording with affected value and ratio. */
export function extractTrainingFeatures(trainingMotions) {
  const byId = new Map();
  for (const rec of trainingMotions) {
    if (!byId.has(rec.recording_id)) byId.set(rec.recording_id, {});
    byId.get(rec.recording_id)[rec.side] = rec.motion;
  }
  const columns = ['recording_id', ...FEATURE_NAMES.flatMap((k) => [k, `${k}_ratio`])];
  const rows = [];
  for (const [id, sides] of byId) {
    if (!sides.affected || !sides.unaffected) throw new Error(`recording ${id} needs both an affected and an unaffected side`);
    const a = cleanFeatures(extractFeatures(sides.affected));
    const u = cleanFeatures(extractFeatures(sides.unaffected));
    const rat = ratios(a, u);
    rows.push([id, ...FEATURE_NAMES.flatMap((k) => [a[k], rat[k]])]);
  }
  return { columns, rows };
}

/** Downsampled trajectories for the analysis view. */
export function trajectories(motion, maxPoints = 120) {
  const s = series(motion);
  const step = Math.max(1, Math.ceil(s.t.length / maxPoints));
  const out = { t: [], hand_height: [], shoulder_flexion: [], trunk_lean: [] };
  const y0 = s.shoulder[0][1];
  const sag0 = Math.atan2(s.spine_shoulder[0][2] - s.spine_base[0][2], s.spine_shoulder[0][1] - s.spine_base[0][1]);
  for (let i = 0; i < s.t.length; i += step) {
    out.t.push(Number(s.t[i].toFixed(3)));
    out.hand_height.push(Number((s.wrist[i][1] - y0).toFixed(3)));
    out.shoulder_flexion.push(Number(angleDeg(sub(s.elbow[i], s.shoulder[i]), sub(s.spine_base[i], s.spine_shoulder[i])).toFixed(1)));
    const tr = sub(s.spine_shoulder[i], s.spine_base[i]);
    out.trunk_lean.push(Number((((Math.atan2(tr[2], tr[1]) - sag0) * 180) / Math.PI).toFixed(1)));
  }
  return out;
}
