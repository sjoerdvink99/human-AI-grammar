// Shared types. Names follow the design identifiers (r1, r2, ...) — see PLAN.md.

/** r1 / r30 — artifact tabular */
export interface Dataset {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
}

export type FieldType = 'quantitative' | 'nominal' | 'temporal' | 'ordinal';

export interface FieldProfile {
  name: string;
  type: FieldType;
  dtype: 'number' | 'string' | 'date' | 'boolean';
  missing: number;
  unique: number;
  samples: unknown[];
  min?: number | string;
  max?: number | string;
  mean?: number;
  /** filled by the model in r2_2 */
  description?: string;
  semanticType?: string;
}

/** r2 — artifact record. r2_1 = profile only, r2_2 = enriched by the model. */
export interface DataSummary {
  name: string;
  rowCount: number;
  fields: FieldProfile[];
  /** r2_2 only */
  datasetDescription?: string;
  enriched: boolean;
}

/** r4, r18, r20, r24, r26 — Vega-Lite spec record without inline data */
export type ChartSpec = Record<string, unknown>;

/** r5, r19, r21 — evaluation record */
export interface Validation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/** r9 — edit context extracted by tool_2 */
export interface EditContext {
  referencedFields: string[];
  encodings: Record<string, unknown>;
  mark: unknown;
  specPaths: string[];
  availableFields: { name: string; type: FieldType }[];
}

/** r10 / r14 — widget declaration DSL (formal) */
export type WidgetDecl =
  | { id: string; type: 'slider'; label: string; min: number; max: number; step: number; default: number }
  | { id: string; type: 'select'; label: string; options: (string | number)[]; default: string | number }
  | { id: string; type: 'color'; label: string; default: string }
  | { id: string; type: 'checkbox'; label: string; default: boolean }
  | { id: string; type: 'text'; label: string; default: string };

/** r10+r11 / r14+r15 after tool_3 sanitize */
export interface WidgetBundle {
  widgets: WidgetDecl[];
  /** JS source: function handler(spec, values, data) { return { spec, transforms } } */
  handler: string;
  /** raw model output, kept for inspection (r10_1 / r11_1) */
  raw?: { widgets: unknown; handler: string };
  sanitizeNotes: string[];
}

/** r22 / r23 / r25 — widget event (instruction record) */
export interface WidgetEvent {
  widgetId: string;
  value: unknown;
  values: Record<string, unknown>;
}

/** r27*, r32*, r34* — Vega-Lite transforms */
export type Transform = Record<string, unknown>;

/** result of tool_5 execute */
export interface HandlerResult {
  spec: ChartSpec;
  transforms?: Transform[];
  error?: string;
}

/** r29 — pipeline record */
export interface PipelineStep {
  id: string;
  sourceWidget: string;
  transform: Transform;
  enabled: boolean;
}
export interface Pipeline {
  steps: PipelineStep[];
}

/** r7 — project file */
export interface ProjectFile {
  format: 'system-x-project';
  version: 1;
  dataset: Dataset;
  spec: ChartSpec;
}

/** trace entry, shown in UI so every step is visible */
export interface StepTrace {
  process: number;
  step: string;
  ok: boolean;
  detail?: string;
}
