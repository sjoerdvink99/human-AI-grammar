// Typed application state, named after the design's identifiers.

export const MODELS = ['haiku', 'sonnet', 'opus'] as const;
export type ModelName = (typeof MODELS)[number];

/** generation_settings / downstream_settings / chat_settings */
export interface GenerationSettings {
  models: ModelName[];
  n: number; // samples per prompt
  systemPrompt: string;
}

/** scorer_settings (model_2) */
export interface ScorerSettings {
  model: ModelName;
  scaleMin: number;
  scaleMax: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * A value flowing along an edge into a template variable: an input value, an instantiated inner
 * template, a table cell, or an upstream response. It carries the variables and metavariables it was made from.
 */
export interface FlowItem {
  text: string;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  /** table rows: items from the same table node with the same row are zipped, not crossed */
  row?: { table: string; index: number };
  /** set when the item is a response (for chaining / chat) */
  response?: ResponseRecord;
}

/** prompt_requests / *_requests */
export interface PromptRequest {
  prompt: string;
  template: string;
  model: ModelName;
  sampleIndex: number;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  history?: ChatMessage[];
  system?: string;
}

export type EvalValue = boolean | number | null;

/** responses / *_responses / evaluated_responses ... */
export interface ResponseRecord {
  id: string;
  sourceNode: string;
  prompt: string;
  template: string;
  model: ModelName;
  sampleIndex: number;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  text: string;
  error?: string;
  history?: ChatMessage[];
  /** evaluation results keyed by evaluator node id */
  evals: Record<string, { value: EvalValue; kind: 'categorical' | 'numeric'; label: string; note?: string }>;
}

/** evaluation_rule */
export interface EvalRule {
  operator: 'contains' | 'not_contains' | 'starts_with' | 'ends_with' | 'equals' | 'regex';
  value: string;
  caseSensitive: boolean;
}

/** ground_truth_rule */
export interface GroundTruthRule {
  column: string;
  operator: 'equals' | 'contains' | 'starts_with';
  normalize: boolean;
}

/** benchmark_dataset */
export interface TableData {
  columns: string[];
  rows: string[][];
}

/** inspection_settings */
export interface InspectionSettings {
  mode: 'grouped' | 'table';
  groupBy: string; // 'model' or a var name or '' for none
  filter: string;
  showEvals: boolean;
}

/** value_plot_settings and the settings of every plot */
export interface PlotSettings {
  evaluator: string; // eval key (node id) to plot; '' = first available
  groupBy: string; // 'model' or var name
  colorBy: string; // '' or var name / 'model'
}

/** evaluation_plot_1 kept across runs so a refined flow can be compared (process 10) */
export interface PlotSnapshot {
  runId: string;
  label: string;
  at: number;
  responses: ResponseRecord[];
}

/** selected_configuration */
export interface SelectedConfiguration {
  model?: string;
  vars: Record<string, string>;
  evaluator: string;
  summary: string;
  nResponses: number;
}

export type RunStatus = { state: 'idle' } | { state: 'running'; done: number; total: number } | { state: 'done'; at: number } | { state: 'error'; message: string };
