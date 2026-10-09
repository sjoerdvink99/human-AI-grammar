// Types named after the design's representation identifiers (without version).

/** generation_settings: instruction record */
export interface GenerationSettings {
  guidanceMin: number;
  guidanceMax: number;
  count: number;
}

/** diffusiondb: artifact tabular — one row */
export interface DbRow {
  id: string;
  prompt: string;
  guidanceScale: number;
  seed: number;
  steps: number;
  sampler: string;
  width: number;
  height: number;
}

/** sampled_parameters: instruction record */
export interface SampledParameters {
  id: string;
  guidanceScale: number;
  seed: number;
  steps: number;
  width: number;
  height: number;
}

/** generated_images: artifact visual */
export interface GeneratedImage {
  id: string;
  runId: string;
  round: number;
  prompt: string;
  params: SampledParameters;
  url: string;
  status: "pending" | "done" | "error";
  error?: string;
}

/** retrieved_results: artifact record */
export interface RetrievedResult extends DbRow {
  similarity: number;
  url: string;
}

/** An item shown in the Image Browser View: either a generated image or a retrieved result. */
export interface BrowserItem {
  id: string;
  kind: "generated" | "retrieved";
  url: string;
  prompt: string;
  guidanceScale: number;
  seed: number;
  steps: number;
  sampler: string;
  similarity?: number;
  x: number;
  y: number;
}

/** image_clusters: artifact graph — one cut level of the dendrogram */
export interface ClusterLevel {
  k: number;
  clusters: Cluster[];
}

export interface Cluster {
  id: string; // "L{level}-C{index}"
  level: number;
  parentId?: string;
  members: string[]; // item ids, ordered by distance to centroid (representatives first)
  cx: number;
  cy: number;
  keywords: { keyword: string; importance: number }[]; // recommended_keywords linked to this cluster
}

/** recommended_keywords + keyword_importance + keyword_cluster_links */
export interface RecommendedKeyword {
  keyword: string;
  importance: number;
  clusterIds: string[];
}

export type StageStatus = "waiting" | "running" | "done" | "error";
export interface Stage {
  key: string;
  label: string; // "[actor op] description"
  status: StageStatus;
  detail?: string;
}

export interface Run {
  id: string;
  round: number;
  createdAt: string;
  prompt: string;
  generationSettings: GenerationSettings;
  status: "running" | "done" | "error";
  error?: string;
  stages: Stage[];
  sampledParameters: SampledParameters[];
  generatedImages: GeneratedImage[];
  retrievedResults: RetrievedResult[];
  items: BrowserItem[];
  clusterLevels: ClusterLevel[];
  recommendedKeywords: RecommendedKeyword[];
}

/** One evaluation criterion (process 2). */
export interface EvaluationCriterion {
  id: string;
  evaluationKeywords: [string, string | null];
  evaluationTexts: [string, string];
  /** image_ratings: itemId -> probability of the positive text */
  ratings: Record<string, number>;
}
