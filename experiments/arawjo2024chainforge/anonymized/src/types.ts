/**
 * Typed representations from design.json. Comments give the design identifiers.
 */

export const MODELS = ['haiku', 'sonnet', 'opus'] as const;

/** r3, r39, r58 (instruction record): model settings */
export interface ModelSettings {
  models: string[];
  /** samples per filled prompt */
  n: number;
  system: string;
}

/** r10 history message */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** r5, r14, r19, r31, r51, r60, r66 (instruction record)*: one model request */
export interface LLMRequest {
  id: string;
  template: string;
  prompt: string;
  system: string;
  model: string;
  sample: number;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  history?: ChatMessage[];
}

/** r7, r16, r21, r33, r53, r62, r68, r65 (artifact record)*: a response record */
export interface ResponseRecord {
  id: string;
  sourceNode: string;
  template: string;
  prompt: string;
  model: string;
  sample: number;
  vars: Record<string, string>;
  metavars: Record<string, string>;
  history?: ChatMessage[];
  response: string;
  error?: string;
}

/** r22, r35, r54 (evaluation categorical) */
export type Verdict = 'pass' | 'fail';
/** a single evaluation value: categorical verdict or number (r26, r41, r46) */
export type EvalValue = Verdict | number | null;

/** r23, r27, r36, r42, r47, r55 (artifact record)*: response record + evaluation */
export interface EvaluatedRecord extends ResponseRecord {
  eval: { value: EvalValue; kind: 'categorical' | 'numeric'; explanation?: string; error?: string; evaluator: string };
}

/** one evaluator run; earlier runs are kept so P10 can compare r56 with r24 */
export interface EvalRun {
  at: number;
  records: EvaluatedRecord[];
}

/** r9 (instruction record): inspector view settings */
export interface InspectSettings {
  layout: 'grouped' | 'table';
  groupBy: string; // var name | '$model' | '' (none)
  filter: string;
}

/** r17, r34 (instruction record): simple evaluator specification */
export interface SimpleEvalSpec {
  operator: 'contains' | 'equals' | 'starts_with' | 'ends_with' | 'regex';
  value: string;
  caseSensitive: boolean;
  negate: boolean;
}

/** r64 (instruction record): split specification */
export interface SplitSpec {
  mode: 'lines' | 'list_items' | 'sentences' | 'code_blocks' | 'regex';
  pattern: string;
}

/** r49 (instruction record): plot specification */
export interface VisSettings {
  chart: 'bar' | 'strip' | 'histogram';
  groupBy: string; // var | '$model' | ''
  colorBy: string; // var | '$model' | ''
}

/** r70 (selection record) */
export interface SelectionRecord {
  evaluator: string;
  group: string;
  record: EvaluatedRecord;
}

/** r71 (artifact tabular) */
export interface TableData {
  columns: string[];
  rows: string[][];
}

/* ---------- node data (pieces of the instruction graph r4/r12/r18/r30/r59) ---------- */

export interface TextFieldsData {
  label: string;
  fields: string[]; // r2
}
export interface TabularData {
  label: string;
  columns: string[]; // r29
  rows: string[][];
}
export interface PromptData {
  label: string;
  template: string; // r1, r57, r63
  settings: ModelSettings; // r3, r58
}
export interface ChatTurnData {
  label: string;
  history: ChatMessage[]; // r10
  template: string; // r11
  settings: ModelSettings; // r3
}
export interface InspectData {
  label: string;
  settings: InspectSettings; // r9
}
export interface SimpleEvalData {
  label: string;
  spec: SimpleEvalSpec; // r17, r34
}
export interface CodeEvalData {
  label: string;
  language: 'javascript' | 'python';
  code: string; // r25
}
export interface LLMScorerData {
  label: string;
  criteria: string; // r38
  min: number;
  max: number;
  model: string; // r39
}
export interface LLMExtractData {
  label: string;
  instruction: string; // r44
  model: string; // r39
}
export interface SplitData {
  label: string;
  spec: SplitSpec; // r64
}
export interface VisData {
  label: string;
  settings: VisSettings; // r49
}

export type NodeKind =
  | 'textfields'
  | 'tabular'
  | 'prompt'
  | 'chat'
  | 'inspect'
  | 'simpleeval'
  | 'codeeval'
  | 'llmscorer'
  | 'llmextract'
  | 'split'
  | 'vis';

export const EVALUATOR_KINDS: NodeKind[] = ['simpleeval', 'codeeval', 'llmscorer', 'llmextract'];
export const RECORD_SOURCE_KINDS: NodeKind[] = ['prompt', 'chat', 'split'];
