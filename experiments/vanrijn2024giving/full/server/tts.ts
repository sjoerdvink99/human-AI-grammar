// [model translate]~ : sentences_1 + speaker_embeddings_1 → speech_1.
// The model (Claude via callModel) acts as the TTS acoustic model and returns a speech score;
// the formant vocoder in synth.ts renders it to audio. Replace synthesizeSpeech() to swap in a neural TTS.
import { z } from 'zod';
import { callModel } from './model.ts';
import { PHONEMES, renderSpeech, type ScorePhoneme, type VoiceParams } from './synth.ts';
import { EMBEDDING_AXES } from './embedding.ts';

const phonemeSchema = z.object({
  p: z.enum(PHONEMES),
  dur_ms: z.number().min(15).max(600),
  stress: z.number().int().min(0).max(2),
  pitch_st: z.number().min(-12).max(12),
});
const clamp = (lo: number, hi: number) => z.number().transform((x) => Math.min(hi, Math.max(lo, x)));
const voiceSchema = z.object({
  f0_hz: clamp(55, 420),
  pitch_range: clamp(0, 2.5),
  formant_scale: clamp(0.7, 1.4),
  breathiness: clamp(0, 1),
  jitter: clamp(0, 1),
  open_quotient: clamp(0.25, 0.85),
  tempo: clamp(0.6, 1.6),
  tilt: clamp(0, 1),
});

const SYSTEM = `You are the acoustic model of a text-to-speech system for robot voices.
Input: one English sentence and a list of speaker embeddings. Each embedding has ${EMBEDDING_AXES.length} named axes in standard units (roughly -3..3, 0 = average adult speaker):
${EMBEDDING_AXES.map((a, i) => `  e${i} ${a.name}: ${a.meaning}`).join('\n')}
Output:
1. "phonemes": the sentence as ARPAbet phonemes (no stress digits; use SIL for pauses, including a short SIL at start and end and between phrases), each with a natural duration in ms at average tempo, lexical stress (0, 1 primary, 2 secondary) and a pitch target in semitones relative to the speaker's baseline that realises natural English intonation (accents on stressed content words, final fall for statements).
2. "voices": exactly one acoustic parameter set per embedding, in the same order, that realises that speaker identity:
  f0_hz (55–420), pitch_range (0 = monotone .. 2.5 very expressive, 1 typical), formant_scale (0.7 long vocal tract/large .. 1.4 short/small; 1 = adult male, ~1.17 adult female, ~1.3 child), breathiness (0..1), jitter (0..1, roughness), open_quotient (0.25 pressed/tense .. 0.85 lax/soft), tempo (0.6 slow .. 1.6 fast, 1 typical), tilt (0 dark/muffled .. 1 bright).
Map every embedding axis consistently and monotonically so that small embedding changes give small, audible voice changes.`;

const outputJsonSchema = {
  type: 'object',
  properties: {
    phonemes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          p: { type: 'string', enum: [...PHONEMES] },
          dur_ms: { type: 'number' },
          stress: { type: 'integer' },
          pitch_st: { type: 'number' },
        },
        required: ['p', 'dur_ms', 'stress', 'pitch_st'],
      },
    },
    voices: {
      type: 'array',
      items: {
        type: 'object',
        properties: Object.fromEntries(Object.keys(voiceSchema.shape).map((k) => [k, { type: 'number' }])),
        required: Object.keys(voiceSchema.shape),
      },
    },
  },
  required: ['phonemes', 'voices'],
};

export interface SpeechScore {
  phonemes: ScorePhoneme[];
  voices: VoiceParams[];
}

/** One model call for a batch of embeddings speaking the same sentence. */
export async function modelTranslate(sentence: string, embeddings: number[][]): Promise<SpeechScore> {
  const prompt = JSON.stringify({
    sentence,
    speaker_embeddings: embeddings.map((e) => Object.fromEntries(e.map((v, i) => [`e${i}`, Math.round(v * 100) / 100]))),
  });
  const result = await callModel({
    system: SYSTEM,
    prompt,
    jsonSchema: outputJsonSchema,
    validate: z.object({ phonemes: z.array(phonemeSchema).min(3).max(200), voices: z.array(voiceSchema) }),
  });
  if (result.voices.length !== embeddings.length) {
    throw new Error(`model returned ${result.voices.length} voices for ${embeddings.length} embeddings`);
  }
  return result as SpeechScore;
}

/** synthesizeSpeech: the full model step, returning audio samples per embedding. */
export async function synthesizeSpeech(sentence: string, embeddings: number[][]): Promise<Float32Array[]> {
  const score = await modelTranslate(sentence, embeddings);
  return score.voices.map((v, i) => renderSpeech(score.phonemes, v, 7 + i));
}
