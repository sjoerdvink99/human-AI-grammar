// Types named after the design's identifiers (without version suffix).

export type ColumnType = 'numeric' | 'categorical';
export interface Column { name: string; type: ColumnType }
export type Row = Record<string, number | string | null>;

/** data: artifact tabular */
export interface Dataset { name: string; description: string; columns: Column[]; rows: Row[] }

/** views: artifact visual (one item of the collection) */
export interface ViewSpec {
  id: string;
  type: 'scatter' | 'histogram' | 'bar';
  x: string;
  y?: string;
  title: string;
}

/** current_selection: selection record */
export interface Selection {
  id: string;
  viewId: string;
  kind: 'brush' | 'categories';
  /** numeric ranges per field (brush) */
  ranges: Record<string, [number, number]>;
  /** chosen categories per field (bar click) */
  categories: Record<string, string[]>;
  mode: 'insights' | 'questions';
}

export interface NumericStat { field: string; selMean: number; restMean: number; selMedian: number; allMedian: number; selStd: number; selMin: number; selMax: number; allMin: number; allMax: number }
export interface CategoricalStat { field: string; shares: { category: string; selShare: number; allShare: number; selCount: number }[] }

/** selection_context: artifact record */
export interface SelectionContext {
  selectionId: string;
  viewId: string;
  description: string;
  count: number;
  total: number;
  numeric: NumericStat[];
  categorical: CategoricalStat[];
}

/** function_calls: artifact record (one item) */
export interface FunctionCall { name: string; args: Record<string, string>; rationale: string }

/** computed_insights: artifact record (one item) */
export interface ComputedInsight {
  id: string;
  call: FunctionCall;
  statement: string;
  values: Record<string, number | string>;
}

/** assessed_insights: evaluation record (one item) */
export interface AssessedInsight extends ComputedInsight {
  score: number; // 0..1 relevance/interestingness to the task
  verdict: 'key' | 'supporting' | 'minor';
  explanation: string;
}

export const INSIGHT_TYPES = ['distribution', 'comparison', 'correlation', 'outlier', 'composition', 'extremes'] as const;
export type InsightType = (typeof INSIGHT_TYPES)[number];

/** insight_types: selection record (one item) */
export interface InsightTypeChoice { type: InsightType; reason: string }

/** text_insights: artifact record (one item) */
export interface TextInsight { title: string; text: string; insight_type: InsightType; evidence: string }

/** source_locations: selection record (one item) */
export interface SourceLocation {
  viewId: string;
  field: string;
  range?: [number, number];
  categories?: string[];
  note: string;
}

/** history: artifact record (entries) */
export type HistoryKind = 'selection' | 'insights' | 'question-insights' | 'qa' | 'task' | 'data';
export interface HistoryEntry {
  id: string;
  time: number;
  kind: HistoryKind;
  summary: string;
  details: unknown;
  /** view snapshots (serialized SVG) at the time of the entry, used as screenshots */
  snapshots: { viewId: string; title: string; svg: string }[];
}

/** tour_steps: artifact record (one item) */
export interface TourStep { targetId: string; title: string; body: string }

/** system_spec: artifact record */
export interface SystemSpec {
  name: string;
  purpose: string;
  components: { id: string; name: string; description: string; interactions: string[] }[];
  analysisFunctions: { name: string; description: string; args: Record<string, 'numeric' | 'categorical'> }[];
  insightTypes: readonly InsightType[];
  views: { id: string; type: string; x: string; y?: string }[];
  dataset: { name: string; columns: Column[]; rowCount: number };
}
