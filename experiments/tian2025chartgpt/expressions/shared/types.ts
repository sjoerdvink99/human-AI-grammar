// Typed representations of the design. Names follow the design identifiers (without versions).

export type FieldType = 'quantitative' | 'nominal' | 'ordinal' | 'temporal';
export type Row = Record<string, string | number | boolean | null>;

/** (table: artifact tabular) */
export interface Table {
  name: string;
  columns: string[];
  rows: Row[];
}

/** (table_context: artifact record) — extracted by tool_2 */
export interface ColumnContext {
  name: string;
  type: FieldType;
  distinct: number;
  samples: (string | number)[];
  min?: number | string;
  max?: number | string;
}
export interface TableContext {
  name: string;
  rowCount: number;
  columns: ColumnContext[];
}

// ---- step answers: one record per sub-task -------------------------------------------------

export const STEP_NAMES = ['columns', 'filter', 'aggregate', 'sort', 'mark', 'encoding'] as const;
export type StepName = (typeof STEP_NAMES)[number];

export const STEP_LABELS: Record<StepName, string> = {
  columns: '1 · Select columns',
  filter: '2 · Filter rows',
  aggregate: '3 · Group & aggregate',
  sort: '4 · Sort & limit',
  mark: '5 · Chart type',
  encoding: '6 · Encode channels',
};

export type FilterOp = '=' | '!=' | '>' | '<' | '>=' | '<=' | 'in' | 'contains';
export interface Filter {
  field: string;
  op: FilterOp;
  value: string | number | (string | number)[];
}
export type AggOp = 'count' | 'sum' | 'mean' | 'median' | 'min' | 'max' | 'distinct';
export interface Aggregate {
  op: AggOp;
  field?: string;
  as: string;
}
export type Mark = 'bar' | 'line' | 'point' | 'area' | 'arc' | 'rect' | 'tick';
export const MARKS: Mark[] = ['bar', 'line', 'point', 'area', 'arc', 'rect', 'tick'];
export interface Channel {
  field: string;
  type: FieldType;
}

export type StepAnswer =
  | { step: 'columns'; columns: string[] }
  | { step: 'filter'; filters: Filter[] }
  | { step: 'aggregate'; groupby: string[]; aggregate: Aggregate | null }
  | { step: 'sort'; sort: { field: string; order: 'ascending' | 'descending' } | null; limit: number | null }
  | { step: 'mark'; mark: Mark }
  | { step: 'encoding'; x?: Channel; y?: Channel; color?: Channel; theta?: Channel };

/** (candidate_paths / retained_paths / regenerated_path: artifact record) */
export interface Path {
  steps: StepAnswer[];
  /** sum of log confidences of the model's answers along the path */
  score: number;
}

/** (step_answers: artifact record) is StepAnswer[] of a complete path */
export type StepAnswers = StepAnswer[];

/** (specification: artifact formal) — a Vega-Lite spec; data is bound by name "table" */
export type Spec = Record<string, any>;

/** (configuration: artifact record) */
export interface ChartConfig {
  title: string;
  mark: Mark;
  x: Channel | null;
  y: Channel | null;
  color: Channel | null;
  theta: Channel | null;
  sortX: 'none' | 'ascending' | 'descending' | 'by-y-ascending' | 'by-y-descending';
  colorScheme: string;
  width: number;
  height: number;
  /** data transforms carried over from the specification (not edited in the form) */
  transform: any[];
}

// ---- curation and training --------------------------------------------------------------------

/** (nvbench_triplets / sampled / abstract / dataset: artifact record) — (utterance, table, vis query) */
export interface Triplet {
  id: string;
  table: string;
  utterance: string;
  vql: string;
  sourceId?: string;
  origin?: 'nvbench' | 'abstract' | 'seed';
}

export type Consistency = 'consistent' | 'inconsistent';

/** (subtask_answers / supervised_examples / training_examples: artifact record) */
export interface SupervisedExample {
  id: string;
  tripletId: string;
  table: string;
  utterance: string;
  step: StepName;
  prefix: StepAnswer[];
  answer: StepAnswer;
}

/** (trained_weights / pretrained_weights: artifact numeric) */
export interface Weights {
  version: number;
  baseModel: string;
  trainedAt: string | null;
  idf: Record<string, number>;
  examples: (SupervisedExample & { vector: Record<string, number> })[];
}

export type PipelineEvent =
  | { type: 'step'; stepIndex: number; step: StepName; candidatePaths: Path[] }
  | { type: 'retained'; retainedPaths: Path[]; specifications: Spec[] }
  | { type: 'regenerated'; stepIndex: number; path: Path }
  | { type: 'done'; stepAnswers?: StepAnswers; specification?: Spec }
  | { type: 'error'; message: string };
