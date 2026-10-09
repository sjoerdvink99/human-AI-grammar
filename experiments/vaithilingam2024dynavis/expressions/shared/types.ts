// Typed representations from design.json. Names follow the design identifiers
// without their version suffix.

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;

/** dataset: artifact tabular */
export interface Dataset {
  name: string;
  columns: string[];
  rows: Row[];
}

export type ColumnType = "quantitative" | "temporal" | "nominal" | "boolean";

export interface ColumnSummary {
  name: string;
  type: ColumnType;
  count: number;
  missing: number;
  unique: number;
  min?: number | string;
  max?: number | string;
  mean?: number;
  samples: Cell[];
  /** added by the model in data_summary_2 */
  description?: string;
  /** added by the model in data_summary_2, e.g. "currency", "year", "country" */
  semanticType?: string;
}

/** data_summary: artifact record. v1 = tool_1 extract, v2 = model expand */
export interface DataSummary {
  datasetName: string;
  rowCount: number;
  columns: ColumnSummary[];
  /** v2 only */
  description?: string;
  /** v2 only: example questions a user could ask */
  suggestedPrompts?: string[];
  expanded: boolean;
}

/** chart_spec and variants: artifact record (a Vega-Lite spec whose data is the named source "table") */
export type ChartSpec = Record<string, any>;

/** chart_validation / repair_validation / retry_validation: evaluation record */
export interface Validation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/** chart_context: artifact record extracted from chart_spec + data_summary */
export interface ChartContext {
  mark: string;
  title?: string;
  encodings: { channel: string; field?: string; type?: string; aggregate?: string }[];
  fieldsUsed: string[];
  params: string[];
  specTransforms: number;
  columns: { name: string; type: ColumnType; domain: Cell[] | [number | string, number | string] }[];
}

/** widget_html + widget_callback (formal). v1 = raw model output, v2 = sanitized/checked */
export interface WidgetCode {
  title: string;
  html: string;
  callback: string;
}

/** widget / requested_widget / transform_widget: artifact visual (a mounted widget) */
export interface Widget extends WidgetCode {
  id: string;
  kind: "edit" | "requested";
  prompt: string;
  /** true once the user has interacted with it (its callback participates in rendering) */
  active: boolean;
  values: WidgetValues;
  error?: string;
}

/** widget_event / requested_widget_event / transform_widget_event: instruction record */
export interface WidgetEvent {
  widgetId: string;
  name: string;
  value: Cell | Cell[];
  values: WidgetValues;
}

export type WidgetValues = Record<string, Cell | Cell[]>;

/** data_transforms: instruction record (collection) */
export type DataTransform =
  | { type: "filter"; field: string; op: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "between" | "contains"; value: Cell | Cell[] }
  | { type: "sort"; field: string; order?: "ascending" | "descending" }
  | { type: "limit"; n: number }
  | { type: "aggregate"; groupby: string[]; op: "count" | "sum" | "mean" | "median" | "min" | "max"; field?: string; as?: string }
  | { type: "bin"; field: string; step: number; as?: string };

export interface MappedTransform {
  transform: DataTransform;
  enabled: boolean;
}

/** widget_transform_mapping: which widget emitted which transforms */
export type WidgetTransformMapping = Record<string, MappedTransform[]>;

/** output of a widget callback */
export interface CallbackResult {
  spec?: ChartSpec;
  transforms?: DataTransform[];
}

export interface StepTrace {
  process: number;
  step: string;
  actor: string;
  status: "running" | "done" | "failed";
  detail?: string;
  at: number;
}
