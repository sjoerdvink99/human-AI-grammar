// Types named after the design's representation identifiers (without version suffix).

/** generation_settings: instruction record */
export interface GenerationSettings {
  numImages: number;
  cfgMin: number;
  cfgMax: number;
  steps: number;
  sampler: string;
  numRetrieved: number;
  numClusters: number;
}

export const DEFAULT_SETTINGS: GenerationSettings = {
  numImages: 8,
  cfgMin: 3,
  cfgMax: 15,
  steps: 50,
  sampler: 'auto',
  numRetrieved: 60,
  numClusters: 5,
};

export const SAMPLERS = ['k_euler_ancestral', 'k_euler', 'k_lms', 'k_dpm_2', 'ddim', 'plms'] as const;

/** sampled_parameters: instruction record (one per generated image) */
export interface SampledParameters {
  cfg: number;
  steps: number;
  sampler: string;
  seed: number;
}

/** diffusiondb: one row of the artifact tabular dataset */
export interface DbRow extends SampledParameters {
  id: string;
  prompt: string;
  svg: string;
}

/**
 * An item in generated_images (source = generated) or retrieved_results (source = retrieved).
 * Both are shown together in the browser.
 */
export interface ImageItem extends SampledParameters {
  id: string;
  source: 'generated' | 'retrieved';
  prompt: string;
  svg: string;
  /** retrieved_results: similarity of the database image to query_embedding */
  similarity?: number;
}

/** image_layout: artifact spatial */
export interface Point { id: string; x: number; y: number }

/** image_clusters: artifact graph (root → cluster → image ids) */
export interface Cluster {
  id: number;
  imageIds: string[];
  centroid: { x: number; y: number };
  /** keyword_cluster_links: keywords linked to this cluster */
  keywords: string[];
}

/** recommended_keywords + keyword_importance */
export interface Keyword {
  text: string;
  importance: number;
  count: number;
  clusterIds: number[];
}

/** The result of process 1's automated steps, returned to the browser. */
export interface Exploration {
  roundId: string;
  prompt: string;
  settings: GenerationSettings;
  sampledParameters: SampledParameters[];
  generated: ImageItem[];
  retrieved: ImageItem[];
  /** image_features, keyed by image id (kept for process 2 evaluation) */
  imageFeatures: Record<string, number[]>;
  layout: Point[];
  clusters: Cluster[];
  keywords: Keyword[];
}

/** SSE events streamed while process 1 runs */
export type PipelineEvent =
  | { type: 'stage'; stage: string; detail?: string }
  | { type: 'params'; sampledParameters: SampledParameters[] }
  | { type: 'image'; index: number; image: ImageItem }
  | { type: 'image_error'; index: number; error: string }
  | { type: 'done'; exploration: Exploration }
  | { type: 'error'; error: string };

/** process 2 response */
export interface EvaluationResult {
  evaluationTexts: string[];
  ratings: Record<string, number>;
}
