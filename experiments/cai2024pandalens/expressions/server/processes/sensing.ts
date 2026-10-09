// Process 3 — passive sensing: model_1 extract, model_2 assign, model_3 assign, then tool_1 evaluate.
// tool_3 (scene transition) runs in the browser on raw pixels and arrives with the request.
import { unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { callModel } from '../llm.ts';
import { saveBase64, dataPath, TMP_DIR } from '../store.ts';
import { tool1EvaluateInterest } from '../../shared/interest.ts';
import {
  AUDIO_TYPES, EMOTIONS,
  type AudioFeatures, type AudioType, type DetectedObject, type Emotion, type Gaze, type SenseRequest, type SenseResult, type Speech,
} from '../../shared/types.ts';

export const describeAudio = (a: AudioFeatures) =>
  `window ${(a.windowMs / 1000).toFixed(0)} s; mean loudness (RMS 0–1) ${a.meanRms.toFixed(3)}, peak ${a.maxRms.toFixed(3)}, loudness variation ${a.rmsStd.toFixed(3)}; ` +
  `spectral centroid ${a.meanCentroidHz.toFixed(0)} Hz; energy share low(<300 Hz) ${(a.lowBand * 100).toFixed(0)}%, mid(300–3000 Hz) ${(a.midBand * 100).toFixed(0)}%, high(>3 kHz) ${(a.highBand * 100).toFixed(0)}%; ` +
  `zero-crossing rate ${a.zeroCrossingRate.toFixed(3)}; frames above noise floor ${(a.activeFraction * 100).toFixed(0)}%`;

// (fpv_1) + (gaze_1) + (interest_categories_1)* -> [model_1 extract] -> (detected_objects_1: label categorical)*
export async function model1ExtractObjects(fpvFile: string, gaze: Gaze | null, interestCategories: string[]): Promise<DetectedObject[]> {
  const out = await callModel<{ objects: DetectedObject[] }>({
    role: 'model_1',
    system: 'You are an object detector for first-person travel footage. You list the salient objects visible in a frame.',
    prompt:
      `The image is the traveller's first-person view.\n` +
      (gaze
        ? `The traveller is looking at normalised position x=${gaze.x.toFixed(2)}, y=${gaze.y.toFixed(2)} (0,0 = top-left).\n`
        : 'Gaze is unknown.\n') +
      `Interest categories: ${JSON.stringify(interestCategories)}\n\n` +
      'List up to 8 salient objects (short noun phrases). For each, set matchesInterest to the one interest category it clearly belongs to, or null; ' +
      'set atGaze to true only for objects at or very near the gaze position.',
    schema: {
      type: 'object',
      properties: {
        objects: {
          type: 'array', maxItems: 8,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              matchesInterest: { anyOf: [{ type: 'string', enum: interestCategories.length ? interestCategories : ['_none_'] }, { type: 'null' }] },
              atGaze: { type: 'boolean' },
            },
            required: ['name', 'matchesInterest', 'atGaze'],
          },
        },
      },
      required: ['objects'],
    },
    images: [fpvFile],
  });
  // Enforce the categorical constraint where the representation is produced.
  const cats = new Set(interestCategories);
  return (out.objects ?? [])
    .filter((o) => typeof o.name === 'string' && o.name.trim())
    .slice(0, 8)
    .map((o) => ({
      name: o.name.trim(),
      matchesInterest: o.matchesInterest && cats.has(o.matchesInterest) ? o.matchesInterest : null,
      atGaze: Boolean(o.atGaze) && Boolean(gaze),
    }));
}

// (speech_1: artifact audio) -> [model_2 assign] -> (speech_emotion_1: label categorical)
export async function model2AssignEmotion(speech: Speech | null): Promise<Emotion> {
  if (!speech || !speech.transcript.trim()) return 'none';
  const out = await callModel<{ emotion: Emotion }>({
    role: 'model_2',
    system: 'You classify the emotion of a traveller\'s spontaneous speech.',
    prompt:
      `Speech transcript from the last few seconds: "${speech.transcript}"\nMean voice loudness (RMS 0–1): ${speech.meanRms.toFixed(3)}\n\n` +
      `Assign exactly one emotion from: ${EMOTIONS.filter((e) => e !== 'none').join(', ')}.`,
    schema: { type: 'object', properties: { emotion: { type: 'string', enum: EMOTIONS.filter((e) => e !== 'none') } }, required: ['emotion'] },
  });
  return EMOTIONS.includes(out.emotion) ? out.emotion : 'neutral';
}

const AUDIO_SYSTEM =
  'You are an acoustic-scene classifier. You receive numeric features of an audio window (no raw audio) and infer what kinds of sound are present.';

// (ambient_audio_1: artifact audio) -> [model_3 assign] -> (audio_types_1: label categorical)*
export async function model3AssignAudioTypes(ambient: AudioFeatures | null, speech: Speech | null): Promise<AudioType[]> {
  if (!ambient) return [];
  const out = await callModel<{ types: AudioType[] }>({
    role: 'model_3',
    system: AUDIO_SYSTEM,
    prompt:
      `Features: ${describeAudio(ambient)}\n` +
      (speech?.transcript ? `Speech recognition heard words in this window.\n` : 'Speech recognition heard no words.\n') +
      `\nAssign 1–3 sound types from: ${AUDIO_TYPES.join(', ')}. Use "silence" when it is quiet.`,
    schema: {
      type: 'object',
      properties: { types: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: [...AUDIO_TYPES] } } },
      required: ['types'],
    },
  });
  return [...new Set((out.types ?? []).filter((t) => AUDIO_TYPES.includes(t)))];
}

/** Runs one sensing round of process 3 up to tool_1 evaluate. */
export async function senseRound(req: SenseRequest, interestCategories: string[]): Promise<SenseResult> {
  const url = saveBase64(TMP_DIR, `fpv-${randomUUID()}.jpg`, req.fpv);
  const file = dataPath(url);
  try {
    // model_1, model_2 and model_3 read disjoint inputs, so they run concurrently.
    const [detectedObjects, speechEmotion, audioTypes] = await Promise.all([
      model1ExtractObjects(file, req.gaze, interestCategories),
      model2AssignEmotion(req.speech),
      model3AssignAudioTypes(req.ambientAudio, req.speech),
    ]);
    const evaluation = tool1EvaluateInterest({
      gaze: req.gaze, interestCategories, detectedObjects, speechEmotion, audioTypes, sceneTransition: req.sceneTransition,
    });
    return { detectedObjects, speechEmotion, audioTypes, sceneTransition: req.sceneTransition, ...evaluation };
  } finally {
    try { unlinkSync(file); } catch { /* ignore */ }
  }
}
