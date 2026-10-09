// Process 2 — AR-assisted muscle strength assessment.
// Each step is named after its design transformation. Run state is persisted after every
// step under the design's identifiers (without version suffix).

import { callModel } from './model.js';
import * as store from './store.js';
import { CMAS_ACTIONS, FEATURE_NAMES, JOINTS, isValidGrade } from '../shared/cmas.js';
import { ANIMATION_LIBRARY, matchAnimation } from '../shared/animations.js';
import { placeAndHighlight } from '../shared/ar.js';

export const STEPS = [
  { key: 'model_1_extract', actor: 'model_1', op: 'extract', label: 'Extract video features (patient + exemplars)', outputs: ['patient_features', 'exemplar_features'] },
  { key: 'model_2_evaluate', actor: 'model_2', op: 'evaluate', label: 'Compare with exemplars → machine grade', outputs: ['machine_grade'] },
  { key: 'tool_1_match', actor: 'tool_1', op: 'match', label: 'Retrieve matching character animation', outputs: ['virtual_motion'] },
  { key: 'model_2_extract', actor: 'model_2', op: 'extract', label: 'Feature heatmap (what drove the grade)', outputs: ['feature_heatmap'] },
  { key: 'model_3_extract', actor: 'model_3', op: 'extract', label: 'Track & segment the patient', outputs: ['patient_mask'], group: 'scene' },
  { key: 'model_4_extract', actor: 'model_4', op: 'extract', label: 'Segment scene surfaces', outputs: ['scene_surfaces'], group: 'scene' },
  { key: 'model_5_extract', actor: 'model_5', op: 'extract', label: 'Estimate patient pose', outputs: ['patient_pose'], group: 'scene' },
  { key: 'tool_2_select', actor: 'tool_2', op: 'select', label: 'Place character & highlight joints', outputs: ['ar_placement', 'joint_highlights'] },
  { key: 'tool_3_compose', actor: 'tool_3', op: 'compose', label: 'Render augmented scene (in browser)', outputs: ['augmented_scene'] },
  { key: 'human_2_evaluate', actor: 'human_2', op: 'evaluate', label: 'Clinician verifies → final grade', outputs: ['final_grade'] },
];

// ---------------------------------------------------------------- helpers
const clamp01 = (n) => Math.min(1, Math.max(0, Number(n)));
const num = (n, what) => {
  const v = Number(n);
  if (!Number.isFinite(v)) throw new Error(`${what} must be a number`);
  return v;
};
const point = (p, what) => {
  if (!Array.isArray(p) || p.length < 2) throw new Error(`${what} must be [x, y]`);
  return [clamp01(num(p[0], what)), clamp01(num(p[1], what))];
};
const polygon = (poly, what, min = 3) => {
  if (!Array.isArray(poly) || poly.length < min) throw new Error(`${what} needs at least ${min} points`);
  return poly.slice(0, 32).map((p) => point(p, what));
};

function actionContext(action) {
  const a = CMAS_ACTIONS[action];
  return `CMAS action: "${a.label}" (id ${action}). Grade scale 0–${a.maxGrade}:\n${a.criteria.map((c, g) => `  ${g}: ${c}`).join('\n')}`;
}

function framesDescription(video) {
  return `The video is ${video.width}×${video.height} px, ${video.duration.toFixed(1)} s long. ${video.frames.length} frames were sampled at t = ${video.frames.map((f) => f.t.toFixed(2)).join(', ')} s. All coordinates you return are normalized to [0,1] with origin at the top-left of the frame (x right, y down).`;
}

/** Validate per-frame output: one entry per sampled frame, attach timestamps. */
function perFrame(raw, video, mapEntry) {
  const list = Array.isArray(raw?.frames) ? raw.frames : null;
  if (!list) throw new Error('missing "frames" array');
  const byIndex = new Map();
  list.forEach((f, k) => byIndex.set(Number.isInteger(f.index) ? f.index : k, f));
  return video.frames.map((fr, i) => {
    const f = byIndex.get(i);
    if (!f) throw new Error(`missing entry for frame ${i}`);
    return { index: i, t: fr.t, ...mapEntry(f, i) };
  });
}

// ---------------------------------------------------------------- model_1 extract
const FEATURE_DEFS = {
  range_of_motion: 'fraction of the full expected range of motion achieved',
  movement_completion: 'how completely the action reaches its end position',
  speed: 'movement speed relative to a healthy child (1 = normal, 0 = extremely slow/none)',
  smoothness: 'fluency of motion (1 = smooth, 0 = jerky, tremulous or interrupted)',
  symmetry: 'left/right symmetry of the movement',
  trunk_stability: 'control and stability of the trunk and head during the action',
  no_compensation: '1 = no compensatory strategies (no rolling, pushing on thighs, hands on surfaces); 0 = heavy compensation',
  independence: '1 = no external help or support; 0 = fully assisted',
};

export async function extractFeatures(video, action) {
  const value = await callModel({
    role: 'You are model_1, a video feature extraction model for the Childhood Myositis Assessment Scale (CMAS) in juvenile dermatomyositis. You look at sampled frames of a recorded movement and encode the movement as a fixed vector of kinematic features. You do not grade.',
    task: `${actionContext(action)}\n\n${framesDescription(video)}\n\nReturn {"features": {${FEATURE_NAMES.map((n) => `"${n}": number`).join(', ')}}, "observations": string}.\nEach feature is in [0,1]:\n${FEATURE_NAMES.map((n) => `- ${n}: ${FEATURE_DEFS[n]}`).join('\n')}\n"observations" is one or two sentences describing what you saw in the movement.`,
    images: store.framePaths(video),
    cwd: store.VIDEO_DIR,
    validate: (raw) => {
      const f = raw?.features;
      if (!f || typeof f !== 'object') throw new Error('missing "features" object');
      const features = {};
      for (const n of FEATURE_NAMES) features[n] = +clamp01(num(f[n], `features.${n}`)).toFixed(3);
      return { features, observations: String(raw.observations || '') };
    },
  });
  return { videoId: video.id, ...value };
}

// ---------------------------------------------------------------- model_2 evaluate
export async function evaluateGrade({ action, patient_features, exemplar_features }) {
  const exemplars = exemplar_features.map((e) => ({ id: e.videoId, grade: e.grade, features: e.features }));
  const ids = new Set(exemplars.map((e) => e.id));
  return callModel({
    role: 'You are model_2, an action quality assessment model. You grade a child\'s CMAS action by comparing the feature vector of the patient video with the feature vectors of reference exemplar videos whose grades were chosen by a pediatric specialist.',
    task: `${actionContext(action)}\n\nReference exemplars (grade known):\n${JSON.stringify(exemplars, null, 1)}\n\nPatient features:\n${JSON.stringify(patient_features.features)}\nPatient observations: ${patient_features.observations}\n\nReturn {"grade": integer, "confidence": number in [0,1], "grade_probabilities": {"0": p, ...} over every grade of the scale, "nearest_exemplars": [ids of the most similar exemplars], "rationale": 2–3 sentences explaining the comparison}.`,
    validate: (raw) => {
      const grade = Number(raw?.grade);
      if (!isValidGrade(action, grade)) throw new Error(`grade must be an integer 0–${CMAS_ACTIONS[action].maxGrade}`);
      const probs = {};
      for (let g = 0; g <= CMAS_ACTIONS[action].maxGrade; g++) probs[g] = clamp01(raw.grade_probabilities?.[g] ?? (g === grade ? 1 : 0));
      const s = Object.values(probs).reduce((a, b) => a + b, 0) || 1;
      for (const g in probs) probs[g] = +(probs[g] / s).toFixed(3);
      return {
        grade,
        confidence: +clamp01(raw.confidence ?? probs[grade]).toFixed(2),
        grade_probabilities: probs,
        nearest_exemplars: (raw.nearest_exemplars || []).filter((id) => ids.has(id)).slice(0, 5),
        rationale: String(raw.rationale || ''),
      };
    },
  });
}

// ---------------------------------------------------------------- model_2 extract
export async function extractHeatmap({ video, action, machine_grade, virtual_motion }) {
  const frames = await callModel({
    role: 'You are model_2, the action quality assessment model, now explaining your own grade prediction as an attention heatmap over the video.',
    task: `${actionContext(action)}\n\nYou predicted grade ${machine_grade.grade} (confidence ${machine_grade.confidence}). Your rationale: ${machine_grade.rationale}\nThe reference character animation for this grade is "${virtual_motion.id}".\n\n${framesDescription(video)}\n\nFor every frame return 1–3 circular regions of the image that most influenced the grade (e.g. a limb that does not reach, a hand pushing on a thigh, a wobbling trunk).\nReturn {"frames": [{"index": frame index, "regions": [{"x": cx, "y": cy, "r": radius in [0.03,0.3], "weight": importance in [0,1], "reason": short text}]}]}.`,
    images: store.framePaths(video),
    cwd: store.VIDEO_DIR,
    validate: (raw) => perFrame(raw, video, (f) => ({
      regions: (Array.isArray(f.regions) ? f.regions : []).slice(0, 4).map((r) => ({
        x: clamp01(num(r.x, 'x')), y: clamp01(num(r.y, 'y')),
        r: Math.min(0.3, Math.max(0.03, num(r.r, 'r'))),
        weight: clamp01(num(r.weight ?? 0.5, 'weight')),
        reason: String(r.reason || ''),
      })),
    })),
  });
  return { frames };
}

// ---------------------------------------------------------------- model_3 extract
export async function extractMask(video) {
  const frames = await callModel({
    role: 'You are model_3, a video instance tracking and segmentation model. You track the child being assessed (the patient) across all frames and segment them, ignoring other people such as clinicians or parents.',
    task: `${framesDescription(video)}\n\nFor every frame return a polygon outlining the patient's body (6–20 points, clockwise). Keep the same person in every frame.\nReturn {"frames": [{"index": frame index, "polygon": [[x, y], ...]}]}.`,
    images: store.framePaths(video),
    cwd: store.VIDEO_DIR,
    validate: (raw) => perFrame(raw, video, (f) => ({ polygon: polygon(f.polygon, 'polygon') })),
  });
  return { frames };
}

// ---------------------------------------------------------------- model_4 extract
const SURFACE_LABELS = ['floor', 'wall', 'ceiling', 'mat', 'bed', 'chair', 'stool', 'table', 'other'];
export async function extractSurfaces(video) {
  const idx = [0, Math.floor(video.frames.length / 2)].filter((v, i, a) => a.indexOf(v) === i);
  const paths = store.framePaths(video);
  return callModel({
    role: 'You are model_4, a semantic segmentation model for indoor scenes.',
    task: `${framesDescription(video)} You are given ${idx.length} representative frame(s) of a static camera.\n\nSegment the large scene surfaces (ignore people). Labels: ${SURFACE_LABELS.join(', ')}. Always include the floor if visible.\nReturn {"surfaces": [{"label": label, "polygon": [[x, y], ...]}]}.`,
    images: idx.map((i) => paths[i]),
    cwd: store.VIDEO_DIR,
    validate: (raw) => {
      if (!Array.isArray(raw?.surfaces)) throw new Error('missing "surfaces" array');
      return {
        surfaces: raw.surfaces.slice(0, 12).map((s) => ({
          label: SURFACE_LABELS.includes(s.label) ? s.label : 'other',
          polygon: polygon(s.polygon, 'surface polygon'),
        })),
      };
    },
  });
}

// ---------------------------------------------------------------- model_5 extract
export async function extractPose(video) {
  const frames = await callModel({
    role: 'You are model_5, a 2D human pose estimation model. You estimate body joint positions of the child being assessed (the patient) in every frame.',
    task: `${framesDescription(video)}\n\nJoints: ${JOINTS.join(', ')} ("l_" = the patient's anatomical left). For each joint give [x, y, confidence]; use confidence < 0.3 for occluded joints you are guessing.\nReturn {"frames": [{"index": frame index, "joints": {"head": [x, y, c], ...}}]}.`,
    images: store.framePaths(video),
    cwd: store.VIDEO_DIR,
    validate: (raw) => perFrame(raw, video, (f) => {
      const joints = {};
      for (const j of JOINTS) {
        const v = f.joints?.[j];
        if (Array.isArray(v) && v.length >= 2) joints[j] = [clamp01(num(v[0], j)), clamp01(num(v[1], j)), clamp01(v[2] ?? 0.5)];
      }
      if (Object.keys(joints).length < 6) throw new Error(`frame ${f.index}: too few joints`);
      return { joints };
    }),
  });
  return { frames };
}

// ---------------------------------------------------------------- orchestration
const active = new Set();

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function runStep(run, step) {
  const s = run.state;
  const video = store.getVideo(run.input.patient_video);
  const action = run.input.cmas_action;
  switch (step.key) {
    case 'model_1_extract': {
      const exemplars = run.input.exemplar_videos.map((id) => store.getVideo(id)).filter(Boolean);
      // exemplar features are cached on the exemplar video: same id, unchanged information
      const [patient, ...ex] = await mapLimit([video, ...exemplars], 3, async (v, i) => {
        if (i > 0 && v.features?.action === action) return v.features.value;
        const value = await extractFeatures(v, action);
        if (i > 0) store.saveVideo({ ...store.getVideo(v.id), features: { action, value } });
        return value;
      });
      s.patient_features = patient;
      s.exemplar_features = ex.map((f, i) => ({ ...f, grade: exemplars[i].grade, name: exemplars[i].name }));
      break;
    }
    case 'model_2_evaluate':
      s.machine_grade = await evaluateGrade({ action, patient_features: s.patient_features, exemplar_features: s.exemplar_features });
      break;
    case 'tool_1_match':
      s.virtual_motion = matchAnimation(action, s.machine_grade.grade, ANIMATION_LIBRARY);
      break;
    case 'model_2_extract':
      s.feature_heatmap = await extractHeatmap({ video, action, machine_grade: s.machine_grade, virtual_motion: s.virtual_motion });
      break;
    case 'model_3_extract': s.patient_mask = await extractMask(video); break;
    case 'model_4_extract': s.scene_surfaces = await extractSurfaces(video); break;
    case 'model_5_extract': s.patient_pose = await extractPose(video); break;
    case 'tool_2_select':
      Object.assign(s, placeAndHighlight({
        mask: s.patient_mask, surfaces: s.scene_surfaces, pose: s.patient_pose,
        heatmap: s.feature_heatmap, clip: s.virtual_motion, video,
      }));
      break;
    case 'tool_3_compose':
      // rendering happens in the browser (public/js/render.js); mark the composition inputs ready
      s.augmented_scene = { ready: true };
      break;
    default:
      throw new Error(`unknown step ${step.key}`);
  }
}

function setStatus(run, key, patch) {
  const st = run.steps.find((x) => x.key === key);
  Object.assign(st, patch);
  store.saveRun(run);
}

/** Run process 2 from step `fromKey` (default: first step); later steps are recomputed. */
export async function execute(runId, fromKey = STEPS[0].key) {
  if (active.has(runId)) throw new Error('This assessment is already running');
  const run = store.getRun(runId);
  const start = STEPS.findIndex((x) => x.key === fromKey);
  if (start < 0 || STEPS[start].actor.startsWith('human')) throw new Error('invalid step');
  active.add(runId);
  run.status = 'running';
  for (let i = start; i < STEPS.length; i++) {
    run.steps[i].status = STEPS[i].actor.startsWith('human') ? 'waiting' : 'pending';
    run.steps[i].error = null;
  }
  store.saveRun(run);
  try {
    let i = start;
    while (i < STEPS.length && !STEPS[i].actor.startsWith('human')) {
      // model_3/4/5 only depend on patient_video, so they run concurrently
      const batch = [STEPS[i]];
      if (STEPS[i].group && i === start) {
        // re-running a single scene step: only that one
      } else if (STEPS[i].group) {
        while (STEPS[i + batch.length]?.group === STEPS[i].group) batch.push(STEPS[i + batch.length]);
      }
      await Promise.all(batch.map(async (step) => {
        setStatus(run, step.key, { status: 'running', startedAt: new Date().toISOString() });
        try {
          await runStep(run, step);
          setStatus(run, step.key, { status: 'done', endedAt: new Date().toISOString() });
        } catch (e) {
          setStatus(run, step.key, { status: 'error', error: e.message, endedAt: new Date().toISOString() });
          throw e;
        }
      }));
      i += batch.length;
      // a single re-run scene step skips its siblings (their outputs are unchanged)
      while (STEPS[i]?.group && STEPS[i].group === STEPS[i - 1].group && batch.length === 1 && STEPS[start].group) {
        run.steps[i].status = 'done';
        i++;
      }
    }
    run.status = 'review';
  } catch (e) {
    run.status = 'error';
    run.error = e.message;
  } finally {
    store.saveRun(run);
    active.delete(runId);
  }
}

export function createRun({ patient_video, cmas_action, clinician }) {
  const exemplar_videos = store.listVideos({ kind: 'training', action: cmas_action })
    .filter((v) => v.exemplar).map((v) => v.id);
  if (!exemplar_videos.length) throw new Error('No reference exemplars selected for this action yet — select some in "1 · Exemplars".');
  const run = {
    id: store.newId('run'),
    createdAt: new Date().toISOString(),
    status: 'pending',
    input: { patient_video, cmas_action, exemplar_videos, clinician: clinician || '' },
    steps: STEPS.map(({ key, actor, op, label }) => ({ key, actor, op, label, status: 'pending' })),
    state: {},
  };
  return store.saveRun(run);
}
