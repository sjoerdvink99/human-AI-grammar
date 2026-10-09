// Typed application state, named after the design's identifiers (without version suffix).

export type Row = Record<string, unknown>
/** dataset: artifact tabular */
export interface Dataset { name: string; rows: Row[] }

export interface SummaryField {
  name: string
  dtype: string
  n_missing: number
  n_unique: number
  min?: unknown
  max?: unknown
  mean?: number
  std?: number
  top_values?: { value: string; count: number }[]
  samples: unknown[]
  description?: string // added by [model expand]
  semantic_type?: string // added by [model expand]
}
/** data_summary: artifact record (v1 from tool_1, v2 enriched by the model) */
export interface DataSummary {
  name: string
  n_rows: number
  n_fields: number
  fields: SummaryField[]
  dataset_description?: string
}

/** chart_spec and its variants: a Vega-Lite spec without a data property */
export type VLSpec = Record<string, unknown>
/** data_transforms / ordered_transforms / enabled_transforms: Vega-Lite transform objects */
export type VLTransform = Record<string, unknown>

/** chart_validation / repair_validation / retry_validation: evaluation record */
export interface Validation {
  ok: boolean
  stage: 'parse' | 'structure' | 'fields' | 'compile' | 'runtime' | 'ok'
  error?: string
  spec?: VLSpec
}

/** chart_context: artifact record extracted by tool_2 */
export interface ChartContext {
  composition: string
  mark: unknown
  encodings: { channel: string; field?: unknown; type?: unknown; aggregate?: unknown; timeUnit?: unknown; value?: unknown }[]
  transforms: unknown[]
  title?: unknown
  width?: unknown
  height?: unknown
  params?: unknown
}

/** model output for widget_html_1 + widget_callback_1 */
export interface WidgetRaw {
  title: string
  html: string
  callback: string
  initial_inputs: Record<string, unknown>
  kind: 'spec' | 'data'
}

/** widget / requested_widget / transform_widget: an installed widget */
export interface InstalledWidget {
  id: string
  order: number
  origin: 'edit' | 'request' // process 4 (edit → widget) or process 5 (requested widget)
  prompt: string
  title: string
  kind: 'spec' | 'data'
  html: string // widget_html_2
  callback: string // widget_callback_2
  keys: string[]
  warnings: string[]
}

/** widget_event: instruction record */
export interface WidgetEvent { widgetId: string; inputs: Record<string, unknown> }

/** widget_transform_mapping: artifact record */
export type WidgetTransformMapping = Record<string, { transforms: VLTransform[]; enabled: boolean; order: number }>

export interface CallbackResult { spec: VLSpec; transforms?: VLTransform[] }

export interface StepLog { id: number; label: string; status: 'running' | 'done' | 'failed'; detail?: string }
