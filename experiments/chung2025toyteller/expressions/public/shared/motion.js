// Shared motion representation (spatial medium) used by browser and server.
// A track is one character's motion: { duration, keyframes: [Pose & {t}] }.
// A scene is { duration, tracks: { A: track, B: track } }.
//
// Pose conventions (2D side view, degrees, "forward" = the direction the figure faces):
//   x        world position in metres, -3..3 (stage centre 0)
//   y        airborne height in metres (0 = feet on ground, >0 jumping)
//   facing   1 = faces right (+x), -1 = faces left
//   torso    lean from vertical, + forward, -60..90
//   head     head tilt, + forward (nod), -45..60
//   lShoulder/rShoulder  upper arm angle from straight down, + forward: 0 hanging, 90 pointing
//                        forward, 180 overhead, -60 behind. Range -90..200
//   lElbow/rElbow        elbow bend 0..160 (forearm folds forward/up)
//   lHip/rHip            thigh angle from straight down, + forward: 90 = knee lifted / kick. -60..130
//   lKnee/rKnee          knee bend 0..160 (shin folds backward)

export const POSE_FIELDS = {
  x: [-3, 3], y: [0, 1.5], torso: [-60, 90], head: [-45, 60],
  lShoulder: [-90, 200], lElbow: [0, 160], rShoulder: [-90, 200], rElbow: [0, 160],
  lHip: [-60, 130], lKnee: [0, 160], rHip: [-60, 130], rKnee: [0, 160],
};
export const ANGLE_FIELDS = Object.keys(POSE_FIELDS).filter((k) => k !== 'x' && k !== 'y');

export const BONES = { torso: 0.55, neck: 0.1, head: 0.12, upperArm: 0.3, foreArm: 0.28, thigh: 0.45, shin: 0.45 };

export function neutralPose(x = 0, facing = 1) {
  return { x, y: 0, facing, torso: 0, head: 0, lShoulder: 5, lElbow: 10, rShoulder: -5, rElbow: 10, lHip: 3, lKnee: 3, rHip: -3, rKnee: 3 };
}

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const r = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Validate and normalise a track. Throws on unusable input, clamps out-of-range values. */
export function validateTrack(track, { maxDuration = 12 } = {}) {
  if (!track || !Array.isArray(track.keyframes)) throw new Error('track must have keyframes[]');
  const kfs = track.keyframes
    .filter((k) => k && typeof k === 'object')
    .map((k) => {
      const out = { t: Number(k.t) || 0, facing: Number(k.facing) < 0 ? -1 : 1 };
      for (const [f, range] of Object.entries(POSE_FIELDS)) {
        const v = Number(k[f]);
        out[f] = r(clamp(Number.isFinite(v) ? v : neutralPose()[f], range), f === 'x' || f === 'y' ? 3 : 1);
      }
      out.t = r(clamp(out.t, [0, maxDuration]), 3);
      return out;
    })
    .sort((a, b) => a.t - b.t);
  if (kfs.length < 2) throw new Error('track needs at least 2 keyframes');
  const duration = r(Math.max(Number(track.duration) || 0, kfs[kfs.length - 1].t), 3);
  if (duration < 0.3) throw new Error('track is too short');
  return { duration, keyframes: kfs };
}

export function validateScene(scene) {
  if (!scene || !scene.tracks) throw new Error('scene must have tracks');
  const tracks = {};
  for (const id of Object.keys(scene.tracks)) tracks[id] = validateTrack(scene.tracks[id]);
  const duration = Math.max(...Object.values(tracks).map((t) => t.duration));
  return { duration, tracks };
}

/** Pose of a track at time t (linear interpolation, facing held from previous keyframe). */
export function samplePose(track, t) {
  const k = track.keyframes;
  if (t <= k[0].t) return { ...k[0] };
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t <= b.t) {
      const u = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
      const p = { t, facing: a.facing };
      for (const f of Object.keys(POSE_FIELDS)) p[f] = a[f] + (b[f] - a[f]) * u;
      return p;
    }
  }
  return { ...k[k.length - 1] };
}

const deg = (a) => (a * Math.PI) / 180;
// direction of a limb whose angle is measured from straight down, + forward
const downDir = (a, f) => [Math.sin(deg(a)) * f, -Math.cos(deg(a))];

/** Forward kinematics: world joint positions for a pose. Feet rest on the ground unless y > 0. */
export function jointPositions(p) {
  const f = p.facing < 0 ? -1 : 1;
  const legs = ['l', 'r'].map((s) => {
    const thigh = p[s + 'Hip'], shin = thigh - p[s + 'Knee'];
    const k = downDir(thigh, f), a = downDir(shin, f);
    return { knee: [k[0] * BONES.thigh, k[1] * BONES.thigh], foot: [k[0] * BONES.thigh + a[0] * BONES.shin, k[1] * BONES.thigh + a[1] * BONES.shin] };
  });
  const lowest = Math.min(legs[0].foot[1], legs[1].foot[1]);
  const pelvis = [p.x, -lowest + p.y];
  const add = (o, v) => [o[0] + v[0], o[1] + v[1]];
  const up = [Math.sin(deg(p.torso)) * f, Math.cos(deg(p.torso))];
  const neck = add(pelvis, [up[0] * BONES.torso, up[1] * BONES.torso]);
  const h = [Math.sin(deg(p.head + p.torso * 0.3)) * f, Math.cos(deg(p.head + p.torso * 0.3))];
  const head = add(neck, [h[0] * (BONES.neck + BONES.head), h[1] * (BONES.neck + BONES.head)]);
  const shoulder = add(pelvis, [up[0] * BONES.torso * 0.92, up[1] * BONES.torso * 0.92]);
  const arm = (s) => {
    const ua = p[s + 'Shoulder'], fa = ua + p[s + 'Elbow'];
    const e = add(shoulder, downDir(ua, f).map((v) => v * BONES.upperArm));
    const hand = add(e, downDir(fa, f).map((v) => v * BONES.foreArm));
    return { elbow: e, hand };
  };
  const L = arm('l'), R = arm('r');
  return {
    pelvis, neck, head, shoulder,
    lElbow: L.elbow, lHand: L.hand, rElbow: R.elbow, rHand: R.hand,
    lKnee: add(pelvis, legs[0].knee), lFoot: add(pelvis, legs[0].foot),
    rKnee: add(pelvis, legs[1].knee), rFoot: add(pelvis, legs[1].foot),
  };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Deterministic text summary of a track, used to put spatial data into model prompts. */
export function describeTrack(track, label = 'track') {
  const kf = track.keyframes.map((k) => {
    const parts = [`t=${k.t}`];
    for (const f of ['x', 'y', 'facing', ...ANGLE_FIELDS]) parts.push(`${f}=${k[f]}`);
    return '  ' + parts.join(' ');
  });
  const first = track.keyframes[0], last = track.keyframes[track.keyframes.length - 1];
  let maxHand = -Infinity, maxY = 0;
  for (let t = 0; t <= track.duration; t += track.duration / 20) {
    const p = samplePose(track, t), j = jointPositions(p);
    maxHand = Math.max(maxHand, j.lHand[1], j.rHand[1]);
    maxY = Math.max(maxY, p.y);
  }
  return [
    `${label}: duration ${track.duration}s, ${track.keyframes.length} keyframes,`,
    `  moves from x=${first.x} to x=${last.x} (displacement ${r(last.x - first.x)} m), max airborne ${r(maxY)} m, highest hand ${r(maxHand)} m`,
    ...kf,
  ].join('\n');
}

export function describeScene(scene) {
  const ids = Object.keys(scene.tracks);
  const lines = ids.map((id) => describeTrack(scene.tracks[id], `character ${id}`));
  if (ids.length === 2) {
    const [a, b] = ids.map((id) => scene.tracks[id]);
    let minGap = Infinity, minContact = Infinity, tContact = 0;
    for (let t = 0; t <= scene.duration; t += scene.duration / 40) {
      const ja = jointPositions(samplePose(a, t)), jb = jointPositions(samplePose(b, t));
      minGap = Math.min(minGap, Math.abs(ja.pelvis[0] - jb.pelvis[0]));
      for (const [x, y] of [[ja, jb], [jb, ja]]) for (const hand of ['lHand', 'rHand'])
        for (const part of ['head', 'neck', 'pelvis', 'shoulder', 'lHand', 'rHand']) {
          const d = dist(x[hand], y[part]);
          if (d < minContact) { minContact = d; tContact = t; }
        }
    }
    lines.push(`interaction: closest distance between bodies ${r(minGap)} m; closest hand contact ${r(minContact)} m at t=${r(tContact)}s (${minContact < 0.15 ? 'touching' : 'no touch'})`);
  }
  return lines.join('\n');
}

/** Resample a track at given times. */
export function resample(track, times) {
  return { duration: track.duration, keyframes: times.map((t) => ({ ...samplePose(track, t), t: r(t, 3) })) };
}

/** Time-stretch a track to a new duration. */
export function retime(track, duration) {
  const s = duration / track.duration;
  return { duration, keyframes: track.keyframes.map((k) => ({ ...k, t: r(k.t * s, 3) })) };
}

/** Blend two tracks (w = weight of b), sampled on the union of their keyframe times. */
export function blendTracks(a, b, w) {
  const duration = Math.max(a.duration, b.duration);
  const A = retime(a, duration), B = retime(b, duration);
  const times = [...new Set([...A.keyframes, ...B.keyframes].map((k) => r(k.t, 3)))].sort((x, y) => x - y);
  return {
    duration,
    keyframes: times.map((t) => {
      const pa = samplePose(A, t), pb = samplePose(B, t), out = { t, facing: w >= 0.5 ? pb.facing : pa.facing };
      for (const f of Object.keys(POSE_FIELDS)) out[f] = r(pa[f] * (1 - w) + pb[f] * w, f === 'x' || f === 'y' ? 3 : 1);
      return out;
    }),
  };
}
