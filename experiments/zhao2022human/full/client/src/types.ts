// Application state, named after the design's identifiers (without version suffix).

export interface ImageItem {
  id: string;
  file: string; // relative to data/
  gt: string; // ground_truth_labels
  pred?: string; // predicted_labels (model_1 assign)
}

export interface Patch {
  id: string;
  imageId: string;
  file: string; // relative to data/
  row: number;
  col: number;
}

export interface Layout { [patchId: string]: { x: number; y: number } }

export interface ModelMetricsRow {
  cls: string;
  support: number;
  correct: number;
  predicted: number;
  precision: number;
  recall: number;
}
export interface ModelMetrics {
  classes: string[];
  rows: ModelMetricsRow[];
  accuracy: number;
  confusion: number[][]; // [gt][pred]
}

export type ConceptLabel = "positive" | "negative";

export interface LabeledPatch {
  patchId: string;
  label: ConceptLabel;
  /** Optional crop in the patch's own pixel fractions [0..1]. */
  crop?: { x: number; y: number; w: number; h: number };
}

export interface ConceptExtractor {
  layer: string;
  dims: string[];
  weights: number[];
  bias: number;
  trainAccuracy: number;
  note: string;
}

export interface ConceptRound {
  round: number;
  labeled: LabeledPatch[];
  augmentedCount: number;
  extractor: ConceptExtractor;
  judgment?: string;
  createdAt: string;
}

export interface Diagnosis {
  conceptPatches: string[];
  conceptImages: string[];
  tcav: { cls: string; score: number; n: number }[];
  confusion: number[][];
  classes: string[];
  diagnosis?: string;
}

export interface Comparison {
  model: string;
  predictions: Record<string, string>;
  confusion: number[][];
  otherConfusion: number[][];
  difference: number[][];
  classes: string[];
  judgment?: string;
}

export interface Concept {
  id: string;
  name: string; // concept_name
  labeled: LabeledPatch[]; // labeled_patches + concept_labels
  rounds: ConceptRound[];
  scores?: Record<string, number>; // concept_scores of the latest round
  diagnosis?: Diagnosis;
  comparisons: Comparison[];
}

export interface AppState {
  config: { model: string; layer: string };
  images: ImageItem[];
  patches: Patch[];
  embeddings: Record<string, number[]>;
  layout: Layout;
  grid: { cols: number; rows: number };
  concepts: Concept[];
}

// ----- client-only -----
/** patch_filter: filters applied to the patch view. */
export interface PatchFilter {
  gt: string; // "" = any
  pred: string;
  correctness: "any" | "correct" | "wrong";
}
export type Overlay = "none" | "correctness" | "gt" | "pred" | "concept";
export interface Job { name: string; step: string; done: number; total: number; error?: string; running: boolean }
export interface ServerState {
  config: { model: string; layer: string };
  layers: Record<string, string[]>;
  comparisonModels: string[];
  datasetSize: number;
  classes: string[];
  images: ImageItem[];
  patches: Patch[];
  layout: Layout;
  grid: { cols: number; rows: number };
  concepts: Concept[];
  metrics: ModelMetrics | null;
}
