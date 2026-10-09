// [tool_1 translate]: voice_configs_1 → speaker_embeddings_1.
import type { VoiceConfig } from '../shared/types.ts';

export const EMBEDDING_AXES = [
  { name: 'size', meaning: 'vocal tract length; positive = larger body, longer tract, lower formants' },
  { name: 'pitch_height', meaning: 'average pitch; positive = higher' },
  { name: 'pitch_variability', meaning: 'intonation range; positive = more melodic, negative = monotone' },
  { name: 'breathiness', meaning: 'positive = breathy/airy, negative = clean' },
  { name: 'roughness', meaning: 'positive = rough, creaky, irregular' },
  { name: 'tension', meaning: 'positive = pressed, tense, strained; negative = lax, soft' },
  { name: 'tempo', meaning: 'inherent speaking rate; positive = faster' },
  { name: 'brightness', meaning: 'positive = bright, crisp; negative = dark, muffled' },
];

/**
 * Fixed mixing matrix (EMBEDDING_AXES × LATENT_DIMS): each latent slider moves several embedding
 * axes at once, like principal components of a speaker-embedding space.
 */
export const MIXING: number[][] = [
  [0.75, 0.2, 0.0, -0.3, 0.1],
  [-0.6, 0.35, 0.2, 0.3, 0.0],
  [0.0, 0.6, -0.3, 0.1, 0.35],
  [-0.1, -0.2, 0.7, 0.1, 0.2],
  [0.35, -0.1, 0.0, 0.6, -0.2],
  [0.1, 0.35, 0.25, -0.4, 0.6],
  [-0.15, 0.4, 0.1, 0.0, -0.55],
  [-0.3, 0.3, -0.4, -0.25, 0.35],
];

export function configToEmbedding(config: VoiceConfig): number[] {
  return MIXING.map((row) => row.reduce((acc, w, j) => acc + w * (config.dims[j] ?? 0), 0));
}

