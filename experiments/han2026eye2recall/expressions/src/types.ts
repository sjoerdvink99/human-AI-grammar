// Typed application state. Names follow the design identifiers (without version suffix).

/** photos_1 (artifact visual)* — one item; photo_1 / next_photo_1 are single Photos. */
export interface Photo {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

/** A normalized point in [0,1]x[0,1]. */
export interface Point {
  x: number;
  y: number;
}

/** calibration_target_1 (artifact spatial) — points on screen the user fixates, in viewport-normalized coordinates. */
export interface CalibrationTarget {
  points: Point[];
}

/** calibration_samples_1 (artifact record)* — eye features paired with the target that was being looked at. */
export interface CalibrationSample {
  features: number[];
  target: Point;
  t: number;
}

/** gaze_mapping_1 (artifact record) — trained ridge regression from eye features to screen position. */
export interface GazeMapping {
  source: GazeSource;
  mean: number[];
  std: number[];
  weightsX: number[]; // last entry is the bias
  weightsY: number[];
  lambda: number;
  trainingError: number; // mean euclidean error in viewport-normalized units
  sampleCount: number;
  trainedAt: string;
}

export type GazeSource = 'webcam' | 'mouse';

/** gaze_samples_1 (artifact record)* — one gaze estimate, in photo-normalized coordinates. */
export interface GazeSample {
  t: number; // ms since viewing started
  x: number;
  y: number;
}

/** rois_1 (selection spatial)* — a region of the photo the user looked at. */
export interface Roi {
  id: number;
  box: { x0: number; y0: number; x1: number; y1: number };
  centroid: Point;
  dwellMs: number;
  share: number; // fraction of total fixation time
  fixations: number;
}

/** dialogue_1 (artifact language) is an ordered list of turns. */
export type Speaker = 'assistant' | 'user';
export interface Turn {
  speaker: Speaker;
  kind: 'summary' | 'question' | 'answer' | 'reply' | 'closing';
  text: string;
}

/** The four (…_prompt_1: instruction record) kinds composed by tool_2. */
export type PromptKind = 'summary' | 'question' | 'followup' | 'closing';

/** (…_prompt_1: instruction record) — composed by tool_2, sent to model_1. */
export interface PromptRecord {
  kind: PromptKind;
  role: string;
  task: string;
  constraints: string[];
  images: { label: string; description: string }[];
  dialogue?: Turn[];
  output: string;
}

export interface GenerateRequest {
  kind: PromptKind;
  photo: string; // data URL
  heatmap?: string; // data URL
  dialogue?: Turn[];
}

export interface GenerateResponse {
  prompt: PromptRecord;
  text: string;
  model: string;
  ms: number;
}
