// Typed application state. Names trace to the design identifiers (r1…r26).

/** Normalised box, all values in 0..1 relative to frame size. (spatial selection: r6, r10, r11, r16) */
export interface Box { x: number; y: number; w: number; h: number }

/** r2: one sampled frame of the video (artifact visual). */
export interface Frame {
  index: number;
  time: number; // seconds
  url: string; // served JPEG
  /** 16x9 grayscale thumbnail (0..255) used by tool steps for shot-change detection */
  signature: number[];
}

/** r3: audio clip around a frame (artifact audio). */
export interface AudioClip {
  index: number; // same index as its frame
  start: number;
  end: number;
  url: string; // served WAV
  features: AudioFeatures;
}

export interface AudioFeatures {
  rms: number; // 0..1
  zcr: number; // zero crossings per sample
  peak: number;
  speechLikely: boolean;
}

/** r7: detector classes produced by model_1 */
export const DETECTOR_CLASSES = ['person', 'face', 'animal', 'vehicle', 'object', 'text'] as const;
export type DetectorClass = (typeof DETECTOR_CLASSES)[number];

/** One model proposal: r6 box + r7 class + r8 label + r9 score */
export interface Proposal {
  id: string;
  frameIndex: number;
  box: Box; // r6
  detectorClass: DetectorClass; // r7
  label?: string; // r8
  rawScore?: number; // model_3 raw output before calibration
  score?: number; // r9 calibrated
  rationale?: string;
}

export type AnnotationSource = 'suggestion' | 'manual';

/** r13: one annotation (artifact record). */
export interface Annotation {
  id: string;
  trackId: string;
  frameIndex: number;
  time: number;
  box: Box;
  label: string;
  source: AnnotationSource;
  proposalId?: string;
  createdAt: string;
}

/** r17: per-frame expanded annotation */
export interface ExpandedAnnotation {
  trackId: string;
  label: string;
  frameIndex: number;
  time: number;
  box: Box;
  interpolated: boolean;
}

/** r18 */
export type Verdict = 'ok' | 'warning' | 'conflict';
export interface ConsistencyIssue {
  trackId: string;
  kind: 'label-conflict' | 'gap' | 'jump';
  severity: 'warning' | 'conflict';
  from: number; // time
  to: number;
  message: string;
}
export interface ConsistencyReport { verdict: Verdict; issues: ConsistencyIssue[] }

/** r19: valid interval (selection numeric) */
export interface Interval { trackId: string; label: string; start: number; end: number }

export type SegmentSource = 'tracks' | 'propagated' | 'edited';

/** r20: labelled time segment (artifact record). */
export interface Segment {
  id: string;
  trackId: string;
  label: string;
  start: number;
  end: number;
  keyframes: { time: number; box: Box }[];
  source: SegmentSource;
}

/** r26: model_3 calibration weights (artifact numeric). score = sigmoid(a*logit(raw)+b) */
export interface ScorerWeights {
  global: { a: number; b: number };
  perLabel: Record<string, { a: number; b: number; n: number }>;
  trainedAt?: string;
  examples: number;
  accuracy?: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  duration: number;
  fps: number; // sampling rate used by decompose
  width: number;
  height: number;
  labelSchema: string[];
  threshold: number; // tool select threshold for r10
  frames: Frame[]; // r2*
  clips: AudioClip[]; // r3*
  proposals: Record<number, Proposal[]>; // r6..r9 per keyframe, kept for training
  annotations: Annotation[]; // r14*
  segments: Segment[]; // r20*
  scorer: ScorerWeights; // r26
}

export const DEFAULT_LABEL_SCHEMA = [
  'person speaking',
  'person silent',
  'animal',
  'vehicle',
  'musical instrument',
  'on-screen text',
  'other object',
];

export const DEFAULT_SCORER: ScorerWeights = { global: { a: 1, b: 0 }, perLabel: {}, examples: 0 };
