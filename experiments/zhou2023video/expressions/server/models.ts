// Model steps of process 2. One prompt per operation, built only from the preceding state.
import type { Animation } from '../shared/animations';
import { getAction, JOINTS } from '../shared/cmas';
import {
  FEATURE_HELP, FEATURE_NAMES, type HeatRegion, type MaskPolygon, type MotionFeatures, type PoseFrame,
  type SceneSurface, type VideoAsset,
} from '../shared/types';
import {
  validateFeatures, validateGrade, validateHeatmap, validateMask, validatePose, validateSurfaces,
} from '../shared/validate';
import { callModelJson } from './llm';
import { frameDir, framePaths } from './store';

const timesOf = (v: VideoAsset) => v.keyframes.map((k) => `frame ${k.index} at ${k.time.toFixed(1)} s`).join(', ');

// ---------- model_1: motion feature extractor ----------
const MODEL_1_SYSTEM =
  'You are model_1, a motion-analysis feature extractor for paediatric physiotherapy videos. ' +
  'You look at keyframes of a child performing a Childhood Myositis Assessment Scale (CMAS) item and ' +
  'measure the movement as numeric features. You never assign a CMAS grade.';

/** model_1 extract: video (+ cmas_action) → features. Used for patient_features_1 and each exemplar_features_1. */
export function model1ExtractFeatures(video: VideoAsset, cmasAction: string): Promise<MotionFeatures> {
  const action = getAction(cmasAction);
  const prompt = `CMAS item: "${action.name}". Video duration ${video.duration.toFixed(1)} s; keyframes: ${timesOf(video)}.
Rate the movement shown with these features, each a number from 0 to 1:
${FEATURE_NAMES.map((f) => `- ${f}: ${FEATURE_HELP[f]}`).join('\n')}
Return {"features": {${FEATURE_NAMES.map((f) => `"${f}": number`).join(', ')}}}.`;
  return callModelJson(
    { role: 'model_1', system: MODEL_1_SYSTEM, prompt, images: framePaths(video), workDir: frameDir(video.id) },
    validateFeatures,
  );
}

// ---------- model_2: grader (evaluate) and its explanation (extract) ----------
const MODEL_2_SYSTEM =
  'You are model_2, the CMAS grading model. You grade a patient\'s performance of one CMAS item by comparing ' +
  'their motion features with exemplar performances whose grades are known, and you can explain which ' +
  'image regions drove your grade.';

/** model_2 evaluate: patient_features + exemplar_features + cmas_action → machine_grade */
export function model2EvaluateGrade(
  cmasAction: string,
  patientFeatures: MotionFeatures,
  exemplarFeatures: { knownGrade: number; features: MotionFeatures }[],
): Promise<number> {
  const action = getAction(cmasAction);
  const fmt = (f: MotionFeatures) => FEATURE_NAMES.map((n) => `${n}=${f[n].toFixed(2)}`).join(' ');
  const prompt = `CMAS item: "${action.name}" (grades 0..${action.maxGrade}).
Grade meanings: ${action.gradeDescriptions.map((d, i) => `${i} = ${d}`).join('; ')}.
Feature meanings: ${FEATURE_NAMES.map((f) => `${f}: ${FEATURE_HELP[f]}`).join('; ')}.

Exemplar performances (known grade → features):
${exemplarFeatures.length ? exemplarFeatures.map((e, i) => `#${i + 1} grade ${e.knownGrade}: ${fmt(e.features)}`).join('\n') : '(no exemplars available — use the grade meanings only)'}

Patient features: ${fmt(patientFeatures)}

Assign the patient one integer grade from 0 to ${action.maxGrade}, consistent with the most similar exemplars.
Return {"grade": integer}.`;
  return callModelJson({ role: 'model_2', system: MODEL_2_SYSTEM, prompt }, validateGrade(cmasAction));
}

/** model_2 extract: patient_video + machine_grade + virtual_motion → feature_heatmap */
export function model2ExtractHeatmap(video: VideoAsset, machineGrade: number, virtualMotion: Animation): Promise<HeatRegion[]> {
  const prompt = `You graded this patient video ${machineGrade} for the movement shown in the reference animation "${virtualMotion.title}".
Keyframes: ${timesOf(video)}.
Explain the grade spatially: for each keyframe, give up to 4 rectangular image regions whose content most influenced the grade (e.g. a limb not reaching full range, trunk lean, hands pushing on support), each with an importance weight 0..1.
Coordinates are normalized to the image: x,y = top-left corner, w,h = size, all in 0..1.
Return {"regions": [{"frame": integer, "box": [x, y, w, h], "weight": number}]}.`;
  return callModelJson(
    { role: 'model_2', system: MODEL_2_SYSTEM, prompt, images: framePaths(video), workDir: frameDir(video.id) },
    validateHeatmap(video.keyframes.length),
  );
}

// ---------- model_3: patient segmentation ----------
export function model3ExtractMask(video: VideoAsset): Promise<MaskPolygon[]> {
  const prompt = `Segment the patient (the child performing the exercise; ignore other people and objects) in every keyframe.
For each frame give a polygon of 8 to 20 points tracing the outline of the patient's body, in normalized image coordinates [x, y] with x right and y down, 0..1.
Return {"masks": [{"frame": integer, "polygon": [[x, y], ...]}]}.`;
  return callModelJson(
    {
      role: 'model_3',
      system: 'You are model_3, a person segmentation model. You output silhouette polygons of the target person.',
      prompt, images: framePaths(video), workDir: frameDir(video.id),
    },
    validateMask(video.keyframes.length),
  );
}

// ---------- model_4: scene surface detection ----------
export function model4ExtractSurfaces(video: VideoAsset): Promise<SceneSurface[]> {
  const paths = framePaths(video);
  const images = [paths[0], paths[Math.floor(paths.length / 2)]];
  const prompt = `The camera is static. Detect the main planar surfaces of the room as seen in frame 0: the floor, walls, and support surfaces (table, bed, chair, mat counts as floor).
For each give its kind (one of "floor", "wall", "table", "bed", "chair", "other") and a polygon of 4 to 8 points in normalized image coordinates [x, y] (x right, y down, 0..1) covering the visible part of the surface, including parts hidden behind the person.
Return {"surfaces": [{"kind": string, "polygon": [[x, y], ...]}]}.`;
  return callModelJson(
    {
      role: 'model_4',
      system: 'You are model_4, a scene-understanding model that detects planar surfaces for augmented-reality placement.',
      prompt, images, workDir: frameDir(video.id),
    },
    validateSurfaces,
  );
}

// ---------- model_5: pose estimation ----------
export function model5ExtractPose(video: VideoAsset): Promise<PoseFrame[]> {
  const prompt = `Estimate the 2D body pose of the patient (the child performing the exercise) in every keyframe.
Use COCO keypoints: ${JOINTS.join(', ')}. "left"/"right" are the patient's own left and right.
Coordinates are normalized image coordinates [x, y] (x right, y down, 0..1). Omit keypoints that are not visible or cannot be inferred.
Return {"poses": [{"frame": integer, "keypoints": {"nose": [x, y], ...}}]}.`;
  return callModelJson(
    {
      role: 'model_5',
      system: 'You are model_5, a human pose estimation model.',
      prompt, images: framePaths(video), workDir: frameDir(video.id),
    },
    validatePose(video.keyframes.length),
  );
}
