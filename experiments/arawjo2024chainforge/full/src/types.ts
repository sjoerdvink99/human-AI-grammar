// Typed application state, named after the design's identifiers.

/** generation_settings / scorer_settings / chat_settings: one configured model */
export interface LLMSpec {
  id: string;
  label: string; // unique display name, used to compare settings side by side
  model: string; // provider alias, e.g. haiku | sonnet | opus
  system: string; // system message
  temperature: number; // recorded; the CLI provider does not apply it
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** input_values / instantiated_inner_templates: a value with the variables used to produce it */
export interface FilledValue {
  text: string;
  vars: Record<string, string>;
  meta: Record<string, string>;
  /** row associations: tabular node id -> row index (keeps inputs and expected outputs together) */
  assoc: Record<string, number>;
  history?: ChatMessage[];
  llm?: string;
}

/** prompt_requests / nested_prompt_requests / benchmark_requests / downstream_requests / chat_requests */
export interface PromptRequest {
  prompt: string;
  vars: Record<string, string>;
  meta: Record<string, string>;
  assoc: Record<string, number>;
  history: ChatMessage[];
  /** when set, only this LLM label continues the conversation */
  llm?: string;
}

export type EvalValue = number | boolean | null;

/** responses / evaluated_responses / *_responses: one prompt x one LLM, with n samples */
export interface ResponseRecord {
  id: string;
  prompt: string;
  vars: Record<string, string>;
  meta: Record<string, string>;
  assoc: Record<string, number>;
  llm: string; // label
  model: string;
  texts: string[]; // response_texts
  errors: string[];
  history: ChatMessage[]; // conversation before this prompt
  evals: Record<string, EvalValue[]>; // evaluator name -> value per sample
}

/** evaluation_rule / ground_truth_rule */
export interface SimpleRule {
  op: 'contains' | 'equals' | 'starts with' | 'ends with' | 'matches regex';
  compareTo: 'value' | 'variable';
  value: string;
  variable: string;
  caseSensitive: boolean;
  negate: boolean;
}

/** inspection_settings */
export interface InspectionSettings {
  layout: 'grouped' | 'table';
  groupBy: string[]; // keys: 'LLM' or variable names
  tableRow: string;
  tableCol: string;
  evalKey: string;
}

/** value_plot_settings */
export interface PlotSettings {
  evalKey: string;
  groupBy: string;
  compareRun: number; // index into history, -1 = none
}

/** selected_configuration */
export interface SelectedConfiguration {
  source: string;
  config: Record<string, string>;
  summary: Record<string, string>;
  at: string;
}

export interface RunSnapshot {
  at: string;
  results: ResponseRecord[];
}

export type RunStatus = 'idle' | 'running' | 'done' | 'error';
