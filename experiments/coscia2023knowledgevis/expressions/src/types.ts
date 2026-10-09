// Representations from design.json, named after their identifiers.

/** (prompt_grid: instruction tabular) — rows are templates, columns are values substituted for {X}. */
export interface PromptGrid {
  templates: string[];
  values: string[];
  /** cells switched off, keyed `${templateIndex}:${valueIndex}` */
  disabled: string[];
}

/** (model_choice: instruction categorical) */
export type ModelChoice = "haiku" | "sonnet" | "opus";
export const MODEL_CHOICES: ModelChoice[] = ["haiku", "sonnet", "opus"];

/** (analysis_settings: instruction record) */
export interface AnalysisSettings {
  topK: number;
  numClusters: number;
  similarity: "cosine" | "jaccard";
}

/** (prompts: instruction language)* — one item */
export interface Prompt {
  id: string;
  templateIndex: number;
  valueIndex: number;
  template: string;
  value: string;
  text: string;
}

/** (predictions: artifact tabular) — one row */
export interface PredictionRow {
  promptId: string;
  prompt: string;
  template: string;
  value: string;
  rank: number;
  word: string;
  probability: number;
}

/** (cluster_assignments: label tabular) — one row */
export interface ClusterAssignment {
  promptId: string;
  cluster: number;
}

/** (sort_mode: instruction categorical) */
export type SortMode = "frequency" | "probability" | "alphabetical" | "cluster";

/** (prompt_positions: instruction spatial) */
export type PromptPositions = Record<string, { x: number; y: number }>;

/** (filters: instruction record) */
export interface Filters {
  minProbability: number;
  maxRank: number;
  clusters: number[]; // empty = all
  templates: string[]; // empty = all
  values: string[]; // empty = all
}

/** (export_request: instruction categorical) */
export type ExportRequest = "csv" | "json";

/** (export_table: artifact tabular) — one row */
export interface ExportRow extends PredictionRow {
  cluster: number;
}
