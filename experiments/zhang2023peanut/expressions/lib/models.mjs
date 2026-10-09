// Model steps of the design. Each operation has its own prompt and output schema and is
// built only from the representations in the state that precedes it.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { callModel } from './llm.mjs';
import {
  OBJECT_TYPES, SOUND_CLASSES, clampBox, groundingFeatures, calibrate,
  DEFAULT_GROUNDING_PARAMETERS, fitGrounding, groundingExamples,
} from '../public/shared/tools.js';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const PARAMS_FILE = () => path.join(DATA_DIR, 'grounding_parameters.json');
const MAX_CANDIDATES = 8;

const fmtAudio = (f) => JSON.stringify(f, null, 0);

// ---------------- model_1 extract ----------------
// (frame_1) + (audio_clip_1) -> candidate_boxes_1* + object_types_1*
const EXTRACT_SYSTEM =
  'You are model_1, an object detector for an audio-visual annotation tool. You locate visible objects ' +
  'that could plausibly be a source of sound (people, animals, vehicles, instruments, devices, machines, water, ...). ' +
  'Report tight bounding boxes in normalised image coordinates (0..1, origin top-left).';
export async function extractObjects({ frame }) {
  const schema = {
    type: 'object',
    properties: {
      objects: {
        type: 'array', maxItems: MAX_CANDIDATES,
        items: {
          type: 'object',
          properties: {
            object_type: { type: 'string', enum: OBJECT_TYPES },
            x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
          },
          required: ['object_type', 'x', 'y', 'w', 'h'],
        },
      },
    },
    required: ['objects'],
  };
  const out = await callModel({
    system: EXTRACT_SYSTEM,
    images: { 'frame.jpg': frame },
    prompt:
      `The image frame.jpg is one video frame. List up to ${MAX_CANDIDATES} distinct objects that could produce sound. ` +
      'For each give object_type (from the allowed list) and its box as x, y (top-left corner), w, h, all as fractions of image width/height. ' +
      'Do not list background regions or duplicate objects. If nothing could produce sound, return an empty list.',
    schema,
  });
  // validation: enforce fixed vocabulary, valid boxes, at most MAX_CANDIDATES
  const candidate_boxes = [], object_types = [];
  for (const o of out.objects || []) {
    const box = clampBox(o);
    if (!box) continue;
    candidate_boxes.push({ id: candidate_boxes.length + 1, ...box });
    object_types.push(OBJECT_TYPES.includes(o.object_type) ? o.object_type : 'other');
    if (candidate_boxes.length >= MAX_CANDIDATES) break;
  }
  return { candidate_boxes, object_types };
}

// ---------------- model_2 assign ----------------
// frame + audio_clip + candidate_boxes* + object_types* -> sound_predictions*
const ASSIGN_SYSTEM =
  'You are model_2, a sound tagger for an audio-visual annotation tool. For each detected object you assign the single ' +
  'sound class that object would be producing in this clip if it were audible. You cannot hear the audio; you see a ' +
  'spectrogram (time on x, frequency on y, low frequencies at the bottom, brighter = louder) and numeric features.';
export async function assignSounds({ frameMarked, spectrogram, audioFeatures, candidate_boxes, object_types }) {
  if (!candidate_boxes.length) return { sound_predictions: [] };
  const schema = {
    type: 'object',
    properties: {
      predictions: {
        type: 'array',
        items: { type: 'object', properties: { id: { type: 'integer' }, sound: { type: 'string', enum: SOUND_CLASSES } }, required: ['id', 'sound'] },
      },
    },
    required: ['predictions'],
  };
  const list = candidate_boxes.map((b, i) => `#${b.id}: ${object_types[i]} at x=${b.x.toFixed(2)} y=${b.y.toFixed(2)} w=${b.w.toFixed(2)} h=${b.h.toFixed(2)}`).join('\n');
  const out = await callModel({
    system: ASSIGN_SYSTEM,
    images: { 'frame_marked.jpg': frameMarked, 'spectrogram.png': spectrogram },
    prompt:
      'frame_marked.jpg shows the video frame with numbered boxes around detected objects. spectrogram.png is the ~1 second ' +
      `audio clip around this frame. Audio features: ${fmtAudio(audioFeatures)}\n\nObjects:\n${list}\n\n` +
      'For every object id return one sound class from the allowed list describing the sound this object type would make here, ' +
      'choosing the class most compatible with the audio when several are possible. Use "none" only for objects that cannot make any sound.',
    schema,
  });
  const byId = new Map((out.predictions || []).map((p) => [p.id, p.sound]));
  const sound_predictions = candidate_boxes.map((b) => { const s = byId.get(b.id); return SOUND_CLASSES.includes(s) ? s : 'other'; });
  return { sound_predictions };
}

// ---------------- model_3 evaluate ----------------
// frame + audio_clip + candidate_boxes* + object_types* + sound_predictions* -> sound_scores*
const EVALUATE_SYSTEM =
  'You are model_3, an audio-visual grounding model. Given a frame with numbered candidate boxes, the sound each would make, ' +
  'and the audio clip (as spectrogram and features), you score how likely each candidate is the source of the sound that is ' +
  'actually audible in the clip. Several sources can be active at once. If the clip is silent all scores are low.';
export async function evaluateGrounding({ frameMarked, spectrogram, audioFeatures, candidate_boxes, object_types, sound_predictions }) {
  if (!candidate_boxes.length) return { sound_scores: [], candidates: [] };
  const schema = {
    type: 'object',
    properties: {
      scores: {
        type: 'array',
        items: { type: 'object', properties: { id: { type: 'integer' }, score: { type: 'number', minimum: 0, maximum: 1 } }, required: ['id', 'score'] },
      },
    },
    required: ['scores'],
  };
  const list = candidate_boxes.map((b, i) => `#${b.id}: ${object_types[i]} -> would sound like "${sound_predictions[i]}"`).join('\n');
  const out = await callModel({
    system: EVALUATE_SYSTEM,
    images: { 'frame_marked.jpg': frameMarked, 'spectrogram.png': spectrogram },
    prompt:
      `Audio features: ${fmtAudio(audioFeatures)}\n\nCandidates:\n${list}\n\n` +
      'Look at the frame (visual cues such as open mouths, hands on instruments, motion blur) and the spectrogram ' +
      '(harmonic stacks = voice/music, broadband bursts = impacts/barks, low rumble = engines). For every id return a score ' +
      'in [0,1]: the probability that this object is producing sound audible in the clip.',
    schema,
  });
  const params = await loadGroundingParameters();
  const byId = new Map((out.scores || []).map((s) => [s.id, Number(s.score)]));
  const candidates = candidate_boxes.map((b, i) => {
    let raw = byId.get(b.id);
    if (!Number.isFinite(raw)) raw = 0;
    raw = Math.max(0, Math.min(1, raw));
    const features = groundingFeatures(b, raw, audioFeatures);
    return { id: b.id, raw_score: raw, features, score: Math.round(calibrate(params, features) * 1000) / 1000 };
  });
  return { sound_scores: candidates.map((c) => c.score), candidates, parameters_version: params.version };
}

// ---------------- model_3 train ----------------
// keyframe_annotations* + frames* + audio_clips* -> grounding_parameters
// The candidates stored on each keyframe annotation carry the grounding features computed from
// their frame and audio clip, so training needs no further model call.
export async function trainGrounding({ keyframe_annotations }) {
  const examples = groundingExamples(keyframe_annotations || []);
  const prev = await loadGroundingParameters();
  const params = fitGrounding(examples, prev);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(PARAMS_FILE(), JSON.stringify(params, null, 2));
  return params;
}

export async function loadGroundingParameters() {
  try { return { ...DEFAULT_GROUNDING_PARAMETERS, ...JSON.parse(await readFile(PARAMS_FILE(), 'utf8')) }; }
  catch { return { ...DEFAULT_GROUNDING_PARAMETERS }; }
}
export async function resetGroundingParameters() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(PARAMS_FILE(), JSON.stringify(DEFAULT_GROUNDING_PARAMETERS, null, 2));
  return { ...DEFAULT_GROUNDING_PARAMETERS };
}
