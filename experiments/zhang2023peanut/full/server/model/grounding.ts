import { callModel } from './provider.js';
import { clamp01, matchVocabulary, toBox } from './validate.js';
import type {
  AudioFeatures, Box, Detection, FrameAnnotation, GroundingParams, SoundPrediction, SoundScore,
} from '../../shared/types.js';

/**
 * model_3 evaluate: audio-visual grounding.
 * In: frame_1 + audio_clip_1 + candidate_boxes_1* (with object types) + sound_predictions_1*,
 * conditioned on the current grounding_parameters (from model_3 train).
 * Out: sound_scores_1*: how likely each detected object is to be making a sound.
 */
export async function groundSounds(
  framePath: string,
  features: AudioFeatures,
  detections: Detection[],
  predictions: SoundPrediction[],
  params: GroundingParams | null,
): Promise<SoundScore[]> {
  if (detections.length === 0) return [];
  const raw = (await callModel({
    role: 'model_3',
    system:
      'You are an audio-visual grounding model. Given a video frame, its detected objects, and the sounds heard at that moment, you estimate for each object how likely it is the visible source of the sound. Objects that cannot produce the heard sounds, or that look inactive, get low scores.',
    prompt: `Detected objects (boxes are fractions of the frame, x,y = top-left):
${detections.map((d) => `- ${d.id}: ${d.objectType} at ${JSON.stringify(roundBox(d.box))}`).join('\n')}
Sounds heard (audio tagging output): ${predictions.map((p) => `${p.sound} (${p.probability.toFixed(2)})`).join(', ') || 'none'}
Audio descriptors: ${JSON.stringify(features)}
${params ? `Adapted grounding parameters learned from this video's annotated keyframes (object type -> sound -> weight): ${JSON.stringify(params.pairWeights)}. Notes: ${params.notes}` : 'No adaptation yet for this video.'}
Return {"scores":[{"id":"<detection id>","score":<0-1 probability the object is sounding>,"likelySound":"<the heard sound it would be making, or null>"}]} with one entry per detection.`,
    images: [framePath],
  })) as { scores?: unknown[] };

  const sounds = predictions.map((p) => p.sound);
  const byId = new Map<string, { score: number; likelySound: string | null }>();
  for (const s of Array.isArray(raw.scores) ? raw.scores : []) {
    const r = (s ?? {}) as Record<string, unknown>;
    if (typeof r.id !== 'string') continue;
    byId.set(r.id, { score: clamp01(r.score, 0), likelySound: matchVocabulary(r.likelySound, sounds) });
  }
  return detections.map((d) => {
    const m = byId.get(d.id) ?? { score: 0, likelySound: null };
    return { detectionId: d.id, likelySound: m.likelySound, score: adapt(m.score, d, predictions, params) };
  });
}

/** Blend the model's judgement with the adapted pair weights so training measurably changes scoring. */
export function adapt(score: number, d: Detection, preds: SoundPrediction[], params: GroundingParams | null): number {
  const weights = params?.pairWeights[d.objectType];
  if (!weights) return score;
  const prior = Math.max(0, ...preds.map((p) => (weights[p.sound] ?? 0) * p.probability));
  return clamp01(0.6 * score + 0.4 * prior);
}

/**
 * model_3 train: incremental adaptation on confirmed keyframe annotations.
 * In: keyframe_annotations_1* + their frames and audio_clips. Out: grounding_parameters_1.
 * The Claude backend cannot be fine-tuned, so "training" fits explicit parameters (object-sound
 * weights) that the grounding step conditions on; sound regions are averaged from the labelled boxes.
 */
export async function trainGrounding(
  keyframes: FrameAnnotation[],
  featuresByFrame: Map<number, AudioFeatures>,
  previous: GroundingParams | null,
): Promise<GroundingParams> {
  const examples = keyframes.map((k) => ({
    frame: k.frameIndex,
    objectType: k.objectType ?? 'unknown',
    sound: k.sound,
    box: k.box ? roundBox(k.box) : null,
    audio: featuresByFrame.get(k.frameIndex),
  }));
  const raw = (await callModel({
    role: 'model_3',
    system:
      'You are the training procedure of an audio-visual grounding model. From annotated examples you fit weights describing which object types emit which sounds in this particular video domain.',
    prompt: `Annotated keyframes (the annotator linked each sound to the sounding object's box):
${JSON.stringify(examples)}
Previous weights: ${JSON.stringify(previous?.pairWeights ?? {})}
Fit weights in [0,1] for every (objectType, sound) pair supported by the examples, and also for plausible co-occurring pairs that the examples contradict (low weight). Keep previous weights unless the new examples change them.
Return {"pairWeights":{"<objectType>":{"<sound>":<0-1>}},"notes":"<one sentence on what is sounding in this video>"}`,
    timeoutMs: 180_000,
  })) as { pairWeights?: unknown; notes?: unknown };

  const pairWeights: GroundingParams['pairWeights'] = {};
  if (raw.pairWeights && typeof raw.pairWeights === 'object') {
    for (const [obj, sounds] of Object.entries(raw.pairWeights as Record<string, unknown>)) {
      if (!sounds || typeof sounds !== 'object' || obj.toLowerCase() === 'unknown') continue;
      const inner: Record<string, number> = {};
      for (const [s, w] of Object.entries(sounds as Record<string, unknown>)) inner[s] = clamp01(w);
      pairWeights[obj.toLowerCase()] = inner;
    }
  }
  // Every labelled pair is guaranteed a high weight even if the model omitted it.
  for (const e of examples) {
    if (e.objectType === 'unknown' || e.sound === 'silence') continue;
    pairWeights[e.objectType] ??= {};
    pairWeights[e.objectType][e.sound] = Math.max(pairWeights[e.objectType][e.sound] ?? 0, 0.8);
  }
  return {
    version: (previous?.version ?? 0) + 1,
    trainedOn: keyframes.length,
    pairWeights,
    soundRegions: meanRegions(keyframes),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 300) : '',
  };
}

function meanRegions(keyframes: FrameAnnotation[]): Record<string, Box> {
  const acc: Record<string, { b: Box; n: number }> = {};
  for (const k of keyframes) {
    if (!k.box) continue;
    const a = (acc[k.sound] ??= { b: { x: 0, y: 0, w: 0, h: 0 }, n: 0 });
    a.b.x += k.box.x; a.b.y += k.box.y; a.b.w += k.box.w; a.b.h += k.box.h; a.n++;
  }
  const out: Record<string, Box> = {};
  for (const [s, { b, n }] of Object.entries(acc)) {
    out[s] = toBox([b.x / n, b.y / n, b.w / n, b.h / n]) ?? b;
  }
  return out;
}

const roundBox = (b: Box) => ({ x: +b.x.toFixed(3), y: +b.y.toFixed(3), w: +b.w.toFixed(3), h: +b.h.toFixed(3) });
