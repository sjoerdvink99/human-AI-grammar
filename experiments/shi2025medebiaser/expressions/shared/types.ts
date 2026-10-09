// Typed representations from design.json. Names follow the design identifiers without versions.

export const IMAGE_SIZE = 64; // images are stored and displayed at 64×64 RGB
export const GRID = 7; // classifier evidence grid (7×7 patches) used for heatmaps and masks

/** (images: artifact visual)* — metadata only; pixels are served as PNG from /api/images/:id.png */
export interface ImageItem {
  id: string;
  name: string;
}

/** (labels: artifact tabular) — one row per image, one 0/1 column per label */
export interface LabelTable {
  labelNames: string[];
  rows: Record<string, number[]>; // imageId -> 0/1 per label
}

/** (label_statistics: artifact tabular) */
export interface LabelStatistics {
  imageCount: number;
  labelNames: string[];
  perLabel: { label: string; count: number; frequency: number }[];
  cooccurrence: number[][]; // [i][j] = images with both label i and j (diagonal = count)
  labelsPerImage: { k: number; images: number }[];
}

/** (cooccurrence_view: artifact visual) — a render-ready spec for the SVG view */
export interface CooccurrenceView {
  labels: string[];
  cells: { row: number; col: number; count: number; conditional: number; intensity: number }[];
  bars: { label: string; count: number; width: number }[];
  maxCount: number;
}

/** (model_choice: selection categorical) */
export const MODEL_CHOICES = ['linear-cam', 'mlp-cam-small', 'mlp-cam-large'] as const;
export type ModelChoice = (typeof MODEL_CHOICES)[number];
export const MODEL_DESCRIPTIONS: Record<ModelChoice, { title: string; text: string; hidden: number }> = {
  'linear-cam': { title: 'Linear CAM', text: 'One linear scorer per label applied to every patch. Fast, limited capacity.', hidden: 0 },
  'mlp-cam-small': { title: 'Patch MLP (24)', text: 'Shared 24-unit hidden layer per patch, then a linear scorer per label.', hidden: 24 },
  'mlp-cam-large': { title: 'Patch MLP (48)', text: 'Shared 48-unit hidden layer per patch. More capacity, slower.', hidden: 48 },
};

/** (training_config: instruction record) */
export interface TrainingConfig {
  epochs: number;
  learningRate: number;
  batchSize: number;
  trainFraction: number;
  valFraction: number; // test fraction = 1 - train - val
  seed: number;
  threshold: number; // probability threshold for assigning a label
  attentionWeight: number; // weight λ of the attention (mask) loss when masks are given
  refineFrom: 'scratch' | 'current'; // retraining starts from scratch or fine-tunes the current classifier
}

export const DEFAULT_CONFIG: TrainingConfig = {
  epochs: 40,
  learningRate: 0.01,
  batchSize: 16,
  trainFraction: 0.6,
  valFraction: 0.2,
  seed: 42,
  threshold: 0.5,
  attentionWeight: 2,
  refineFrom: 'current',
};

/** training_images / validation_images / test_images */
export interface Split {
  train: string[];
  val: string[];
  test: string[];
}

export interface EpochLog {
  epoch: number;
  trainLoss: number;
  attentionLoss: number;
  valLoss: number;
}

/** (classifier: artifact numeric) — summary sent to the client (weights stay on the server) */
export interface ClassifierSummary {
  id: string;
  version: number;
  arch: ModelChoice;
  source: 'initial' | 'annotation-masks' | 'approved-heatmaps';
  parentId: string | null;
  createdAt: string;
  history: EpochLog[];
  bestEpoch: number;
  maskCount: number;
}

/** (predictions / updated_predictions: label tabular) */
export interface Predictions {
  classifierId: string;
  provider: string;
  threshold: number;
  rows: Record<string, number[]>; // imageId -> probability per label
}

/** (heatmaps: artifact visual)* — imageId -> per label GRID×GRID evidence scores */
export interface Heatmaps {
  classifierId: string;
  grids: Record<string, number[][]>;
}

/** (ranking_criterion: selection categorical) */
export const RANKING_CRITERIA = ['false_negatives', 'false_positives', 'uncertain', 'highest_loss'] as const;
export type RankingCriterion = (typeof RANKING_CRITERIA)[number];
export const RANKING_LABELS: Record<RankingCriterion, string> = {
  false_negatives: 'Missed (false negatives)',
  false_positives: 'Wrongly assigned (false positives)',
  uncertain: 'Most uncertain',
  highest_loss: 'Highest loss',
};

/** (ranked_cases: artifact tabular) */
export interface RankedCase {
  rank: number;
  imageId: string;
  split: 'train';
  truth: number;
  probability: number;
  predicted: number;
  score: number;
}

/** masks: GRID-independent 64×64 binary masks encoded as base64 of a Uint8Array(64*64) */
export type MaskData = string;

/** (performance_metrics: evaluation tabular) */
export interface LabelMetrics {
  label: string;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  auc: number;
  support: number;
}
export interface MetricsTable {
  classifierId: string;
  perLabel: LabelMetrics[];
  macro: Omit<LabelMetrics, 'label'>;
}
export interface PerformanceMetrics {
  split: 'test';
  after: MetricsTable; // from updated_predictions (classifier_2)
  before: MetricsTable; // from predictions (classifier_1), kept for comparison
}

/** (attention_comparisons: artifact visual)* */
export interface AttentionComparison {
  imageId: string;
  label: string;
  kind: 'annotated' | 'test';
  before: number[];
  after: number[];
  mask: MaskData | null;
  insideBefore: number | null; // share of positive evidence inside the mask
  insideAfter: number | null;
}

export interface Round {
  id: string;
  index: number;
  classifierId: string; // classifier_1
  predictions: Predictions | null;
  heatmaps: Heatmaps | null;
  focusLabel: string | null;
  rankingCriterion: RankingCriterion | null;
  rankedCases: RankedCase[] | null;
  selectedImages: string[];
  annotationMasks: Record<string, MaskData>;
  refinedClassifierId: string | null; // classifier_2
  updatedPredictions: Predictions | null;
  performanceMetrics: PerformanceMetrics | null;
  attentionComparisons: AttentionComparison[] | null;
  technicalReview: string | null;
  decision: 'accept' | 'reject' | null;
  // process 3
  approvedHeatmaps: { imageId: string; label: string }[];
  approvalClassifierId: string | null;
  full?: boolean; // false when large fields were stripped from the summary
}

export interface Job {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'error';
  message: string;
  progress: number; // 0..1
  history: EpochLog[];
  error?: string;
}

export interface WorkspaceSummary {
  datasetName: string | null;
  images: ImageItem[];
  labels: LabelTable | null;
  modelChoice: ModelChoice | null;
  trainingConfig: TrainingConfig;
  split: Split | null;
  classifiers: ClassifierSummary[];
  currentClassifierId: string | null;
  rounds: Round[];
  provider: string;
}
