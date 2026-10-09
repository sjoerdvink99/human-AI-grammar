// Types named after the design identifiers (version suffix dropped).

export type Cell = string | number | null;
export type Row = Record<string, Cell>;

/** Generic table: used for r2 (dataset), r5 (evaluated table), r9 (labels), r12 (dictionary). */
export interface Table {
  columns: string[];
  rows: Row[];
}

/** r1 — artifact record (collection): an evaluator template. */
export interface EvaluatorTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  outputType: "score" | "label";
  labels: string[];
  scaleMin: number;
  scaleMax: number;
  criteria: string;
  outputColumn: string;
}

/** r3 — selection categorical: id of the chosen template. */
export type TemplateSelection = string | null;

/** r4 — instruction record: the evaluation specification. */
export interface EvaluationSpec {
  templateId: string;
  targetColumns: string[];
  criteria: string;
  outputType: "score" | "label";
  labels: string[];
  scaleMin: number;
  scaleMax: number;
  outputColumn: string;
  includeRationale: boolean;
}

/** Request body for POST /api/evaluate: exactly r3 + r2 + r4. */
export interface EvaluateRequest {
  selection: TemplateSelection; // r3
  dataset: Table; // r2
  spec: EvaluationSpec; // r4
}

export interface EvaluateJob {
  id: string;
  status: "running" | "done" | "error";
  done: number;
  total: number;
  error?: string;
  warnings: string[];
  result?: Table; // r5
}

/** r6 — selection record: fields chosen from r5 for one chart. */
export interface FieldSelection {
  mark: "bar" | "point" | "line" | "histogram" | "boxplot";
  x: string | null;
  y: string | null;
  color: string | null;
  aggregate: "count" | "mean" | "sum" | "median" | "none";
}

/** One panel within r7. */
export interface Panel {
  id: string;
  title: string;
  fields: FieldSelection;
  col: number; // 0-based grid column
  row: number; // 0-based grid row
  w: number; // columns spanned
  h: number; // rows spanned
}

/** r7 — artifact spatial: the dashboard layout. */
export interface Layout {
  columns: number;
  panels: Panel[];
}

/** r9 row — a label attached to a chart. */
export interface ChartLabel {
  panelId: string;
  label: string;
  value: string;
}

/** r11 — instruction record: a data operation. */
export interface DataOperation {
  op: "filter" | "sort" | "derive" | "drop";
  column: string;
  operator: "==" | "!=" | ">" | ">=" | "<" | "<=" | "contains" | "is empty" | "not empty";
  value: string;
  direction: "asc" | "desc";
  newColumn: string;
  expression: string;
}

/** r12 row — data dictionary entry. */
export interface DictionaryEntry {
  column: string;
  type: "text" | "number" | "category" | "date" | "id";
  description: string;
}
