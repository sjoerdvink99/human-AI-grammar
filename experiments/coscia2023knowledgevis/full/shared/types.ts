// Typed representations from design.json. Names follow the design identifiers (without version).

/** prompt_grid: fill-in-the-blank sentence templates and the subjects substituted into them. */
export interface PromptGrid {
  /** Each template contains exactly one [MASK] and optionally [X] (the subject slot). */
  templates: string[];
  subjects: string[];
}

/** model_choice: the masked language model chosen for probing. */
export const MODEL_CHOICES = [
  'bert-base-uncased',
  'bert-large-uncased',
  'roberta-base',
  'distilbert-base-uncased',
  'albert-base-v2',
] as const;
export type ModelChoice = (typeof MODEL_CHOICES)[number];

/** analysis_settings: prediction settings such as the number of top words. */
export interface AnalysisSettings {
  topK: number; // 3..30
  clusterCount: number; // target number of semantic groups, 2..20
}

/** prompts: the prompt variations built from templates and subjects. */
export interface Prompt {
  id: string; // "p0", "p1", ...
  template: string;
  templateIndex: number;
  subject: string; // '' when the template has no [X]
  text: string; // template with [X] replaced, [MASK] kept
}

/** predictions: one row per (prompt, rank). */
export interface PredictionRow {
  promptId: string;
  rank: number; // 1-based
  word: string;
  probability: number; // 0..1
}

/** cluster_assignments: semantic group for each predicted word. */
export interface ClusterAssignment {
  word: string;
  clusterId: number;
  clusterLabel: string;
}

export interface AnalyzeRequest {
  promptGrid: PromptGrid;
  modelChoice: ModelChoice;
  analysisSettings: AnalysisSettings;
}

export interface AnalyzeResponse {
  prompts: Prompt[];
  predictions: PredictionRow[];
  clusterAssignments: ClusterAssignment[];
  modelChoice: ModelChoice;
  analysisSettings: AnalysisSettings;
}

/** sort_mode */
export type SortMode = 'probability' | 'rank';

/** filters */
export type SetMode = 'all' | 'shared' | 'unique';
export interface Filters {
  subjects: string[]; // included subjects
  setMode: SetMode;
}

/** export_request */
export type ExportRequest = 'csv' | 'json';

/** export_table row */
export interface ExportRow {
  prompt: string;
  template: string;
  subject: string;
  rank: number;
  word: string;
  probability: number;
  cluster: string;
}

export const MASK = '[MASK]';
export const SUBJECT = '[X]';
