/** Types shared by the browser and the server. Names follow design identifiers. */

/** r1 — training spec (formal). Parsed form of the JSON code the user edits. */
export interface TrainingSpec {
  model: string;
  parameters: { name: string; min: number; max: number; description: string }[];
  pairing?: string;
  notes?: string;
}

/** r4 — learned weights (numeric). */
export type Weights = Record<string, number>;

export interface TrainRequest {
  trainingSpec: string; // r1, as code
  exampleTerrains: string[]; // r2*, PNG data URLs
  exampleSketches: string[]; // r3*, PNG data URLs
}
export interface TrainResponse {
  weights: Weights; // r4
  rationale: string;
  warnings: string[];
}

export type StrokeKind = 'ridge' | 'valley' | 'river' | 'peak';
export interface Stroke {
  kind: StrokeKind;
  /** points normalised to 0..1 in the sketch frame */
  points: [number, number][];
}

/** r9 / r18 — numeric instruction */
export interface Controls {
  strength: number; // 0..1 how much generated content replaces the existing terrain
  heightScale: number; // 0.5..1.5 vertical scale applied to generated content
  detail: number; // 0..1 amount of fine detail requested
  seed: number; // integer
}

/** r10 / r19 — conditioning sent to the model */
export interface ConditioningPayload {
  /** coarse elevation grid of the frame, rows of digits 0..9 */
  grid: number[][];
  strokes: Stroke[];
}

export interface GenerateRequest {
  mode: 'global' | 'region';
  conditioning: ConditioningPayload; // r10 or r19 (includes sketch strokes r8/r17)
  controls: Controls; // r9 / r18
  weights: Weights; // r4
}
export interface GenerateResponse {
  svg: string; // r11 / r20
  summary: string;
}
