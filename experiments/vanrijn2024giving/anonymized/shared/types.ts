// Types named after the design identifiers (rN without version suffix).

/** r3 — artifact record: item metadata */
export interface ItemRecord {
  title: string;
  creator: string;
  year: number | null;
  medium: string;
  style: string;
  keywords: string[];
}

/** One collection item bundles r1 (image), r2 (caption), r3 (record). */
export interface Item {
  id: string;
  /** r1 — artifact visual: URL of the image file */
  image: string;
  /** r2 — artifact language */
  caption: string;
  /** r3 — artifact record */
  record: ItemRecord;
  /** ids of r6 sounds attached by tool_2 compose (process 1) */
  soundIds: string[];
}

/** r4 — artifact numeric: image feature vector produced by tool_1 translate. All values 0..1. */
export interface Features {
  itemId: string;
  brightness: number;
  saturation: number;
  warmth: number;
  contrast: number;
  complexity: number;
  hue: number;
}
export const FEATURE_KEYS = ['brightness', 'saturation', 'warmth', 'contrast', 'complexity', 'hue'] as const;

export type Waveform = 'sine' | 'triangle' | 'square' | 'saw' | 'pluck' | 'pad';
export interface ScoreNote {
  pitch: number; // MIDI 24..108
  start: number; // beats
  dur: number; // beats
  vel: number; // 0..1
  voice: 'lead' | 'bass' | 'chord';
}
/** Symbolic music produced by the model in process 1 before rendering. */
export interface Score {
  title: string;
  tempo: number;
  key: string;
  scale: string;
  lead: Waveform;
  bass: Waveform;
  chord: Waveform;
  durationSec: number;
  notes: ScoreNote[];
  rationale: string;
}

/** r5 — artifact audio: raw rendering of the model's score */
export interface RawAudio {
  id: string;
  itemId: string;
  file: string;
  score: Score;
  createdAt: string;
}

/** r6 — artifact audio: processed clip (tool_1 modify) */
export interface Sound {
  id: string;
  itemId: string;
  rawId: string;
  file: string;
  durationSec: number;
  peakDb: number;
  title: string;
  createdAt: string;
}

/** r7 — selection record */
export interface SoundSelection {
  itemId: string;
  soundId: string;
  decision: 'keep' | 'discard';
}

export type Modality = 'image' | 'sound';

/** r8 / r10 — label language*: labels on one target (item id or sound id) */
export interface LabelSet {
  targetId: string;
  labels: string[];
}

/** r9 / r11 — evaluation record: review of one label across the collection */
export interface LabelReview {
  label: string;
  action: 'keep' | 'rename' | 'drop';
  renameTo: string;
  note: string;
}

/** r14 / r16 — evaluation tabular: one rating session */
export interface RatingRow {
  targetId: string;
  descriptor: string;
  value: number; // 1..7
}
export interface RatingSession {
  id: string;
  modality: Modality;
  rater: string;
  createdAt: string;
  rows: RatingRow[];
}

/** r15 / r17 — evaluation tabular: aggregated ratings */
export interface AggregateRow {
  targetId: string;
  descriptor: string;
  mean: number;
  sd: number;
  n: number;
}
export interface AggregateTable {
  modality: Modality;
  composedAt: string;
  sessions: number;
  rows: AggregateRow[];
}

/** r18 — artifact numeric: per-descriptor summary of r15 */
export interface ProfileSummary {
  extractedAt: string;
  descriptors: { descriptor: string; min: number; mean: number; max: number; sd: number }[];
}

/** r20/r21 and r23/r24 */
export interface MatchResult {
  itemId: string;
  record: ItemRecord;
  score: number;
  detail: Record<string, number>;
}

export interface Db {
  items: Item[];
  features: Features[];
  rawAudio: RawAudio[];
  sounds: Sound[];
  selections: SoundSelection[];
  labels: Record<Modality, LabelSet[]>;
  reviews: Record<Modality, LabelReview[]>;
  vocabulary: string[];
  descriptors: string[];
  sessions: RatingSession[];
  aggregates: Partial<Record<Modality, AggregateTable>>;
  profile: ProfileSummary | null;
}
