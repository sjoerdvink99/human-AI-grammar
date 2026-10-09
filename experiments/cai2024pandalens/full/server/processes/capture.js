// Process 3 — AI-initiated moment capture (model_1, model_2, model_3, tool_3, tool_1).
import { callModelValidated } from '../model.js';
import { OBJECT_CLASSES, SOUND_CLASSES, EMOTIONS, POSITIVE_EMOTIONS } from '../vocab.js';
import { compareFrames } from '../tools/frames.js';

const strArr = { type: 'array', items: { type: 'string' } };

/** (fpv_1) -> [model_1 extract] -> (detected_objects_1: label categorical)* */
export async function detectObjects(framePath) {
  const r = await callModelValidated({
    actor: 'model_1',
    system: 'You are model_1, an object detector for first-person video from smart glasses. Output JSON only.',
    prompt: `Detect up to 8 clearly visible objects in the image. Use ONLY these class labels: ${OBJECT_CLASSES.join(', ')}.\n` +
      'For each give a bounding box as fractions of image width/height: x, y (top-left), w, h in [0,1], and a confidence in [0,1]. ' +
      'Return an empty list if nothing from the list is visible.',
    images: [framePath],
    schema: {
      type: 'object',
      properties: {
        objects: { type: 'array', items: { type: 'object', properties: {
          label: { type: 'string' }, confidence: { type: 'number' },
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        }, required: ['label', 'x', 'y', 'w', 'h'] } },
      },
      required: ['objects'],
    },
  }, (r) => (Array.isArray(r.objects) ? null : 'objects must be an array'));
  const clamp = (v) => Math.max(0, Math.min(1, Number(v) || 0));
  return r.objects
    .filter((o) => OBJECT_CLASSES.includes(o.label))
    .map((o) => ({ label: o.label, confidence: clamp(o.confidence ?? 0.5), box: { x: clamp(o.x), y: clamp(o.y), w: clamp(o.w), h: clamp(o.h) } }));
}

/** (speech_1) -> [model_2 assign] -> (speech_emotion_1: label categorical) */
export async function classifySpeechEmotion(speech) {
  // No voice activity in the window → nothing to classify.
  if (!speech || (!speech.transcript?.trim() && !(speech.voiced > 0.15))) return 'neutral';
  const r = await callModelValidated({
    actor: 'model_2',
    system: 'You are model_2, a speech emotion classifier. You receive prosodic features and the transcript of a short speech window. Output JSON only.',
    prompt: `Transcript (may be empty): "${speech.transcript || ''}"\n` +
      `Prosody: mean pitch ${speech.pitchHz ?? '?'} Hz, pitch variability ${speech.pitchStd ?? '?'} Hz, loudness (RMS) ${speech.rms ?? '?'}, ` +
      `voiced fraction ${speech.voiced ?? '?'}.\nClassify the speaker's emotion as exactly one of: ${EMOTIONS.join(', ')}.`,
    schema: { type: 'object', properties: { emotion: { type: 'string', enum: EMOTIONS } }, required: ['emotion'] },
  }, (r) => (EMOTIONS.includes(r.emotion) ? null : `emotion must be one of ${EMOTIONS}`));
  return r.emotion;
}

const audioPrompt = (f) =>
  `Acoustic features of a few seconds of ambient audio:\n${JSON.stringify(f)}\n` +
  '(rms = loudness 0–1; zcr = zero-crossing rate; centroidHz = spectral centroid; bands = relative energy in low <300 Hz, mid 300–2000 Hz, high >2000 Hz; ' +
  'flux = spectral change over time; voiced = fraction of frames with periodic pitch; onsets = transient events per second; transcriptSnippet = words recognised nearby, if any.)\n';

/** (ambient_audio_1) -> [model_3 assign] -> (audio_types_1: label categorical)* */
export async function classifyAudioTypes(ambient) {
  if (!ambient) return [];
  const r = await callModelValidated({
    actor: 'model_3',
    system: 'You are model_3, an environmental audio classifier. Output JSON only.',
    prompt: audioPrompt(ambient) + `Which sound categories are most likely present (1–3)? Use ONLY: ${SOUND_CLASSES.join(', ')}.`,
    schema: { type: 'object', properties: { types: strArr }, required: ['types'] },
  }, (r) => (Array.isArray(r.types) ? null : 'types must be an array'));
  return [...new Set(r.types.filter((t) => SOUND_CLASSES.includes(t)))].slice(0, 3);
}

/** (ambient_audio_1) -> [model_3 assign] -> (ambient_category_1: label categorical)   (used by process 5) */
export async function classifyAmbientCategory(ambient) {
  if (!ambient) return 'silence';
  const r = await callModelValidated({
    actor: 'model_3',
    system: 'You are model_3, an environmental audio classifier. Output JSON only.',
    prompt: audioPrompt(ambient) + `What is the single dominant sound category? Use ONLY: ${SOUND_CLASSES.join(', ')}.`,
    schema: { type: 'object', properties: { category: { type: 'string', enum: SOUND_CLASSES } }, required: ['category'] },
  }, (r) => (SOUND_CLASSES.includes(r.category) ? null : 'invalid category'));
  return r.category;
}

/** [tool_1 evaluate] -> (interest_1: label categorical). Deterministic rules. */
export function evaluateInterest({ gaze, interest_categories, detected_objects, speech_emotion, audio_types, scene_transition }, lastCaptureAt) {
  const reasons = [];
  let score = 0;
  const wanted = new Set(interest_categories?.objects || []);
  const matches = detected_objects.filter((o) => wanted.has(o.label));
  const inBox = (o) => gaze && gaze.x >= o.box.x && gaze.x <= o.box.x + o.box.w && gaze.y >= o.box.y && gaze.y <= o.box.y + o.box.h;
  const gazed = matches.filter(inBox);
  if (gazed.length) { score += 2; reasons.push(`looking at ${gazed.map((o) => o.label).join(', ')}`); }
  else if (matches.length) { score += 1; reasons.push(`sees ${matches.map((o) => o.label).join(', ')}`); }
  const sounds = audio_types.filter((t) => (interest_categories?.sounds || []).includes(t));
  if (sounds.length) { score += 1; reasons.push(`hears ${sounds.join(', ')}`); }
  if (POSITIVE_EMOTIONS.includes(speech_emotion)) { score += 1; reasons.push(`sounds ${speech_emotion}`); }
  if (scene_transition) { score += 0.5; reasons.push('new scene'); }
  const cooldown = Date.now() - (lastCaptureAt || 0) < 30000;
  const interesting = score >= 2 && !cooldown;
  return { interesting, score, reasons, cooldown };
}

let lastCaptureAt = 0;
export function markCaptured() { lastCaptureAt = Date.now(); }

/** Runs process 3 up to (interest_1). Model steps that only need their own inputs run concurrently. */
export async function analyzeMoment({ framePath, gray, gaze, ambient_audio, speech, interest_categories }) {
  const [detected_objects, speech_emotion, audio_types] = await Promise.all([
    detectObjects(framePath),               // model_1 extract
    classifySpeechEmotion(speech),          // model_2 assign
    classifyAudioTypes(ambient_audio),      // model_3 assign
  ]);
  const { scene_transition, difference } = compareFrames(gray); // tool_3 extract
  const interest = evaluateInterest(        // tool_1 evaluate
    { gaze, interest_categories, detected_objects, speech_emotion, audio_types, scene_transition }, lastCaptureAt);
  return { detected_objects, speech_emotion, audio_types, scene_transition, difference, interest };
}
