import { callModel } from './provider.js';
import { clamp01, matchVocabulary } from './validate.js';
import type { AudioFeatures, SoundPrediction } from '../../shared/types.js';

/**
 * model_2 assign: audio tagging.
 * In: audio_clip_1 (spectrogram image + acoustic descriptors), plus object_types_1* which are present
 * in the preceding state. Out: sound_predictions_1*, restricted to the sound vocabulary.
 */
export async function tagAudio(
  spectrogramPath: string,
  features: AudioFeatures,
  objectTypes: string[],
  vocabulary: string[],
): Promise<SoundPrediction[]> {
  const raw = (await callModel({
    role: 'model_2',
    system:
      'You are an audio tagging model. You classify a short audio segment into sound types from a fixed vocabulary, judging from its spectrogram and acoustic descriptors.',
    prompt: `Classify the sound in this ~1 s audio segment.
Spectrogram image: time runs left to right, frequency (0-8 kHz, linear) bottom to top, brightness = energy.
Acoustic descriptors: ${JSON.stringify(features)}
(rms is loudness 0-1; bands are energy fractions below 500 Hz, 500-4000 Hz, above 4000 Hz; pitchHz is the fundamental if periodic.)
Object types visible in the matching video frame (context only, the sound may come from off-screen): ${objectTypes.length ? objectTypes.join(', ') : 'none detected'}.
Allowed sound types: ${vocabulary.join(', ')}, silence.
Return {"predictions":[{"sound":"<one allowed sound type>","probability":<0-1>}]} with up to 5 entries, most likely first. Use "silence" when rms is near zero.`,
    images: [spectrogramPath],
  })) as { predictions?: unknown[] };
  const allowed = [...vocabulary, 'silence'];
  const seen = new Set<string>();
  const out: SoundPrediction[] = [];
  for (const p of Array.isArray(raw.predictions) ? raw.predictions : []) {
    const r = (p ?? {}) as Record<string, unknown>;
    // Enforce the categorical vocabulary here, not only in the prompt.
    const sound = matchVocabulary(r.sound, allowed);
    if (!sound || seen.has(sound)) continue;
    seen.add(sound);
    out.push({ sound, probability: clamp01(r.probability, 0.3) });
  }
  return out.sort((a, b) => b.probability - a.probability).slice(0, 5);
}
