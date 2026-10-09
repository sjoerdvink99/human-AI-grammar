// Types named after the design's representations (see PLAN.md / README.md).

export type Cell = string | number;
export type Row = Record<string, Cell> & { id: string };

/** tabular medium: rows and columns. Every row has a stable `id`. */
export interface Table {
  columns: string[];
  rows: Row[];
}

export interface OutputField {
  name: string;
  type: 'text' | 'number' | 'enum' | 'list';
  values?: string[];
  maxItems?: number;
  description: string;
}

export interface InputSlot {
  slot: string;
  description: string;
}

/** model_catalog: (artifact record)* */
export interface CatalogModel {
  id: string;
  name: string;
  task: string;
  description: string;
  inputs: InputSlot[];
  outputs: OutputField[];
}

/** input_mapping: (instruction record) — model input slot -> persona column */
export type InputMapping = Record<string, string>;

/** model_data: (artifact tabular), versioned (model_data_1, model_data_2, ...) */
export interface ModelData extends Table {
  version: number;
  modelId: string;
  outputColumns: string[];
  /** model errors / validation problems per row id */
  rowErrors: Record<string, string>;
  note?: string;
}

/** instance: (selection record) — reference to one model_data row */
export type Instance = { rowId: string } | null;

export type ComponentKind = 'heading' | 'text' | 'badge' | 'bar' | 'button' | 'box' | 'list';

export type Binding = { type: 'field'; field: string } | { type: 'static'; text: string };

export interface ProtoComponent {
  id: string;
  kind: ComponentKind;
  x: number;
  y: number;
  w: number;
  h: number;
  binding: Binding;
  fontSize: number;
  color: string;
  background: string;
  hideWhenEmpty: boolean;
}

/** prototype: (artifact spatial) — a frame with positioned, data-bound components */
export interface Prototype {
  width: number;
  height: number;
  components: ProtoComponent[];
}

export type ErrorTagKind = 'mismatch' | 'low_confidence' | 'empty_output' | 'overflow' | 'model_error';

/** error_tags: (label tabular) — one row per tag */
export interface ErrorTag {
  rowId: string;
  tag: ErrorTagKind;
  field: string;
  detail: string;
}

export type ConditionOp = '<' | '<=' | '>' | '>=' | '=' | '!=' | 'contains' | 'is empty' | 'is not empty' | 'has tag';
export type ConditionAction = 'set' | 'clear';

/** condition: (instruction record) — IF field op value THEN action target [= newValue] */
export interface Condition {
  field: string;
  op: ConditionOp;
  value: string;
  action: ConditionAction;
  target: string;
  newValue: string;
}

/** One completed round of the process-3 loop, kept so rounds can be compared. */
export interface Round {
  n: number;
  diagnosis: string;
  condition: Condition;
  before: ModelData;
  after: ModelData;
  kept: boolean;
  prototype: Prototype;
  tagCount: { before: number; after: number };
  at: string;
}
