// Typed representations from design.json. Names follow the design identifiers without versions.

export type Cell = string | number | null;

/** table: artifact tabular */
export interface Table {
  id: string;
  name: string;
  columns: string[];
  rows: Record<string, Cell>[];
}

export type ColumnType = 'quantitative' | 'nominal' | 'temporal';

export interface ColumnContext {
  name: string;
  type: ColumnType;
  distinct: number;
  min?: number | string;
  max?: number | string;
  samples: (string | number)[];
}

/** table_context: artifact record */
export interface TableContext {
  tableId: string;
  tableName: string;
  rowCount: number;
  columns: ColumnContext[];
}

/** The six predefined subtasks answered sequentially by model_1. */
export const SUBTASK_IDS = ['columns', 'filters', 'aggregation', 'chartType', 'encoding', 'sort'] as const;
export type SubtaskId = (typeof SUBTASK_IDS)[number];

export const FILTER_OPS = ['==', '!=', '>', '>=', '<', '<=', 'in'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export interface Filter {
  column: string;
  op: FilterOp;
  value: string | number | (string | number)[];
}

export const AGG_OPS = ['none', 'count', 'sum', 'mean', 'median', 'min', 'max'] as const;
export type AggOp = (typeof AGG_OPS)[number];
export const TIME_UNITS = ['year', 'yearmonth', 'month', 'day'] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];

export interface Aggregation {
  /** aggregate applied to the measure (y / theta) */
  op: AggOp;
  /** measure column; '*' for count of rows; null when op is 'none' */
  field: string | null;
  /** optional binning of a temporal grouping column */
  timeUnit: { field: string; unit: TimeUnit } | null;
}

export const CHART_TYPES = ['bar', 'line', 'point', 'area', 'arc'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface Encoding {
  x: string | null;
  y: string | null;
  color: string | null;
}

export interface Sort {
  by: 'none' | 'x' | 'y';
  order: 'ascending' | 'descending';
}

/** step_answers: artifact record — the answers to the six subtasks */
export interface StepAnswers {
  columns: string[];
  filters: Filter[];
  aggregation: Aggregation;
  chartType: ChartType;
  encoding: Encoding;
  sort: Sort;
}

/** candidate_paths / retained_paths: artifact record* */
export interface CandidatePath {
  answers: Partial<StepAnswers>;
  /** sum of log probabilities of each step's chosen answer */
  logProb: number;
  /** per-step probability, for display */
  stepProbs: Partial<Record<SubtaskId, number>>;
}

/** Vega-Lite specification (formal). Data is bound by name 'table' at render time. */
export type VegaLiteSpec = Record<string, any>;

export interface RetainedCandidate extends CandidatePath {
  answers: StepAnswers;
  spec: VegaLiteSpec;
}

/** configuration: artifact record (process 4) */
export interface ChannelConfig {
  field: string;
  type: ColumnType;
  aggregate: AggOp;
  timeUnit: TimeUnit | null;
}
export interface ChartConfig {
  mark: ChartType;
  x: ChannelConfig | null;
  y: ChannelConfig | null;
  color: ChannelConfig | null;
  sort: Sort;
  filters: Filter[];
}

/** nvbench_triplets / abstract_triplets / dataset items: data–utterance–chart triplets */
export interface Triplet {
  id: string;
  tableId: string;
  utterance: string;
  spec: VegaLiteSpec;
  /** set on triplets produced by model_2 */
  abstractOf?: string;
  round?: number;
  source: 'nvbench' | 'abstract';
}

/** trained_weights: artifact numeric */
export interface TrainedWeights {
  baseModel: string;
  trainedAt: string | null;
  /** IDF term weights learned over training utterances */
  idf: Record<string, number>;
  /** exemplar bank: per training triplet, its term vector and stepwise targets */
  exemplars: {
    id: string;
    tableId: string;
    utterance: string;
    vector: Record<string, number>;
    targets: Record<SubtaskId, unknown>;
  }[];
  stats: { trainExamples: number; heldOut: number; epochs: number };
}

/** supervised_examples: one sequential training example per (triplet, subtask) */
export interface SupervisedExample {
  tripletId: string;
  tableId: string;
  subtask: SubtaskId;
  tableContext: TableContext;
  utterance: string;
  previousAnswers: Partial<StepAnswers>;
  instruction: string;
  target: unknown;
}
