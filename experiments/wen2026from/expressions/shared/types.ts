// Representations from design.json, named after their identifiers (without version).
import { z } from 'zod';

/** companion_choice: selection categorical — the fixed set of companions. */
export const COMPANIONS = ['cat', 'dog', 'rabbit', 'bird', 'fox', 'turtle', 'none'] as const;
export type CompanionChoice = (typeof COMPANIONS)[number];
export const CompanionChoiceSchema = z.enum(COMPANIONS);

/** Which follow-up question model_1 is asking. */
export const QUESTION_KINDS = ['environment', 'sound', 'companion'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** environment_question / sound_question / companion_question: instruction language */
export const QuestionSchema = z.object({
  question: z.string().min(5).max(400),
});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** scene_spec: artifact record */
export const SceneSpecSchema = z.object({
  title: z.string().min(1).max(80),
  support_summary: z.string().min(1).max(400),
  intention: z.string().min(1).max(400),
  environment: z.object({
    setting: z.string().min(1).max(300),
    time_of_day: z.string().min(1).max(60),
    weather: z.string().min(1).max(100),
    mood: z.string().min(1).max(100),
    palette: z.array(hex).min(3).max(6),
  }),
  sound: z.object({
    elements: z.array(z.string().min(1).max(80)).min(1).max(6),
    intensity: z.enum(['soft', 'moderate', 'lively']),
  }),
  companion: z.object({
    preference: z.string().min(1).max(200),
    temperament: z.string().min(1).max(200),
  }),
  grounding_phrase: z.string().min(1).max(200),
});
export type SceneSpec = z.infer<typeof SceneSpecSchema>;

/** skybox_prompt: instruction language */
export const SkyboxPromptSchema = z.object({
  skybox_prompt: z.string().min(40).max(1500),
});

/** sound_prompt: instruction record */
export const SoundPromptSchema = z.object({
  description: z.string().min(10).max(600),
  mood: z.string().min(1).max(100),
  tempo: z.enum(['still', 'slow', 'moderate']),
  duration_seconds: z.number().int().min(15).max(60),
  layers: z
    .array(
      z.object({
        source: z.string().min(1).max(80),
        prominence: z.number().min(0).max(1),
      }),
    )
    .min(1)
    .max(6),
});
export type SoundPrompt = z.infer<typeof SoundPromptSchema>;

/** model_4 output */
export const CompanionSelectionSchema = z.object({
  companion_choice: CompanionChoiceSchema,
});

/** skybox_hdr: produced by model_5 as an equirectangular SVG panorama. */
export const SkyboxSvgSchema = z.object({
  svg: z.string().min(100).max(400_000),
});

/** The synthesis vocabulary the soundscape renderer understands. */
export const SOUND_LAYER_TYPES = [
  'wind', 'rain', 'waves', 'stream', 'fire', 'birds', 'crickets', 'chimes', 'drone', 'rumble',
] as const;
export const SoundRecipeSchema = z.object({
  layers: z
    .array(
      z.object({
        type: z.enum(SOUND_LAYER_TYPES),
        gain: z.number().min(0).max(1),
        brightness: z.number().min(0).max(1),
        rate: z.number().min(0).max(1),
        pitch_hz: z.number().min(40).max(2000),
        pan: z.number().min(-1).max(1),
      }),
    )
    .min(1)
    .max(8),
});
export type SoundRecipe = z.infer<typeof SoundRecipeSchema>;

/** soundscape: artifact audio (WAV, base64) plus the recipe it was rendered from. */
export interface Soundscape {
  wav_base64: string;
  recipe: SoundRecipe;
}

/**
 * Metadata carried inside vr_sanctuary. tool_1 compose only receives
 * skybox_cubemap + soundwave + companion_choice, so this is all it knows.
 */
export interface SanctuaryInfo {
  companion: CompanionChoice;
}
