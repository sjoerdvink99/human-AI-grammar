// Types shared by server and client. Identifiers in comments refer to design.json.

/** Axes of the numeric style vector produced by model_2 translate (r25, r27, r31). Each score is in [0, 1]. */
export const STYLE_AXES = [
  'warm (vs cool) colour',
  'bright (vs dark)',
  'saturated (vs muted)',
  'high contrast',
  'visually complex / detailed',
  'realistic (vs abstract)',
  'organic (vs geometric)',
  'energetic (vs calm)',
  'playful (vs serious)',
  'gloomy / ominous',
  'textured / handmade',
  'vintage / nostalgic',
] as const;

/** r24: one style in the library. */
export interface StyleRecord {
  name: string;
  description: string;
}

/** r24 + r25 kept together, as in the design state `(r24)* + (r25)*`. */
export interface StyleLibrary {
  styles: StyleRecord[]; // r24
  vectors: number[][]; // r25, aligned with styles
  builtAt: string;
}

/** A scored match from tool_2 match (r28, r32). */
export interface StyleMatch extends StyleRecord {
  score: number;
  vector: number[];
}

export type ImageMode = 'prompt' | 'passage';
