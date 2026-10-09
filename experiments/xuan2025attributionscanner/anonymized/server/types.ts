// Shared types. Names follow the design identifiers (r1 … r23); see PLAN.md / README.md.

/** r1 (artifact visual) + r2 (label categorical): one dataset image with its ground-truth label. */
export interface Image {
  id: string;
  file: string;
  /** r2 ground-truth label */
  label: string;
  /** "train" images are the classifier's labelled reference set; "test" images are audited. */
  split: 'train' | 'test';
  meta: Record<string, string>;
}

export interface DatasetInfo {
  name: string;
  classes: string[];
  concepts: string[];
  images: Image[];
}

/** r3 (artifact numeric, versioned): model parameters = one reliance weight per concept. */
export interface ModelVersion {
  version: number;
  weights: number[];
  createdAt: string;
  parent?: number;
  trainLog?: TrainLog;
}

/** Raw backbone output for one image (cached; independent of r3). */
export interface RawConcepts {
  activations: number[]; // K values in [0,1]
  grids: number[][]; // K × 16 (4×4, row-major) values in [0,1]
}

/** r4 (artifact numeric): weighted concept features for one image. */
export interface Features {
  concepts: number[];
  grids: number[][];
}

export const GRID = 4;

export interface ClusterStat {
  cluster: number;
  n: number;
  correct: number;
  accuracy: number;
  errorRate: number;
  meanConfidence: number;
  classMix: Record<string, number>;
  predMix: Record<string, number>;
  topConcepts: { concept: string; value: number }[];
}

export interface Region {
  cluster: number;
  hull: [number, number][];
  centroid: [number, number];
}

export interface Shape {
  cluster: number;
  path: string;
  color: string;
}

/** Output of processes 1 and 2 for one model version. */
export interface Analysis {
  dataset: string;
  modelVersion: number;
  createdAt: string;
  imageIds: string[]; // audited (test) images, index-aligned with the arrays below
  features: Features[]; // r4
  predictions: string[]; // r5
  confidences: number[]; // r6
  saliency: number[][]; // r7 (16 values per image)
  embeddings: number[][]; // r8
  projection: [number, number][]; // r9 (normalised to [0,1])
  clusters: number[]; // r10
  overview: {
    clusterStats: ClusterStat[]; // r11
    regions: Region[]; // r12
    shapes: Shape[]; // r13
    overallAccuracy: number;
  };
}

/** r20 (label record): a human annotation of a cluster. */
export interface Annotation {
  id: string;
  cluster: number;
  name: string;
  verdict: 'spurious' | 'genuine-error' | 'correct' | 'unclear';
  concepts: string[];
  note: string;
  updatedAt: string;
}

/** r21 (evaluation numeric): scores for one annotation. */
export interface AnnotationScore {
  annotationId: string;
  accuracyGap: number;
  conceptReliance: number;
  saliencyShare: number;
}

export interface TrainLog {
  fromRun: number;
  selected: string[]; // r22
  augmented: string[]; // r23 file names
  relevance: number[]; // per concept, from tool_7 train
  before: number[];
  after: number[];
}

export interface Job {
  id: string;
  kind: 'analyse' | 'fix';
  status: 'running' | 'done' | 'error';
  step: string;
  log: string[];
  error?: string;
  result?: unknown;
}
