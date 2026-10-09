// Typed application state, named after the design's identifiers (without versions).

/** data: one row of the tabular dataset shown in the VA interface. */
export interface Review {
  id: number;
  hotel: string;
  city: string;
  category: "Budget" | "Midscale" | "Luxury";
  date: string; // YYYY-MM-DD
  price: number; // nightly price in EUR
  rating: number; // 1..5
  text: string;
}

export type ViewId = "scatter" | "bar" | "timeline" | "table";

/** system_spec: description of the existing VA interface's views and encodings. */
export interface SystemSpec {
  name: string;
  dataset: { name: string; description: string; fields: { name: string; type: string; description: string }[] };
  views: {
    id: ViewId;
    title: string;
    chart: string;
    encodings: { channel: string; field: string; description: string }[];
    interactions: string[];
  }[];
  links: { from: ViewId; to: ViewId; description: string }[];
}

/** tour_steps*: generated onboarding explanations. */
export interface TourStep {
  target: ViewId | "chat" | "stream";
  title: string;
  body: string;
}

/** current_selection: the data items the analyst currently selects in a view. */
export interface Selection {
  view: ViewId;
  kind: "brush" | "category" | "range" | "row";
  description: string; // e.g. "price 80–150 and rating 1–2.5"
  filter: {
    price?: [number, number];
    rating?: [number, number];
    city?: string[];
    date?: [string, string];
  };
  ids: number[];
}

export interface FieldStats {
  mean: number;
  median: number;
  min: number;
  max: number;
}

/** selection_context: captured state of views and selection for the model. */
export interface SelectionContext {
  selection: Omit<Selection, "ids"> & { count: number };
  total: number;
  selected: { price: FieldStats; rating: FieldStats; cityCounts: Record<string, number>; categoryCounts: Record<string, number> };
  overall: { price: FieldStats; rating: FieldStats; cityCounts: Record<string, number>; categoryCounts: Record<string, number> };
  visibleViews: ViewId[];
  sampleTexts: { id: number; text: string; rating: number; city: string }[];
}

/** function_calls*: chosen analytical functions with parameters. */
export interface FunctionCall {
  name: InsightFunctionName;
  args: Record<string, string | number>;
}

export type InsightFunctionName =
  | "compare_mean"
  | "correlation"
  | "outliers"
  | "category_share"
  | "trend"
  | "extreme_items";

/** computed_insights*: rule-based results. */
export interface ComputedInsight {
  id: string;
  function: InsightFunctionName;
  args: Record<string, string | number>;
  description: string;
  value: number;
  ids: number[]; // rows that support the insight
}

/** assessed_insights*: insights ranked and explained by the model. */
export interface AssessedInsight extends ComputedInsight {
  score: number; // 0..1 relevance to task
  explanation: string;
  view: ViewId; // view to annotate
}

export const INSIGHT_TYPES = [
  "sentiment",
  "recurring_topics",
  "complaints",
  "praise",
  "comparison_with_rest",
  "price_value_perception",
] as const;
export type InsightType = (typeof INSIGHT_TYPES)[number];

/** text_insights*: findings from the model reading selected text data. */
export interface TextInsight {
  finding: string;
  evidence: number[]; // review ids
  view: ViewId;
}

/** A visible annotation attached to a view (label role). */
export interface Annotation {
  id: string;
  view: ViewId;
  text: string;
  ids: number[];
  source: "direct" | "question" | "answer";
  /** display number, shared across all views */
  n?: number;
}

/** One saved exploration step in history. */
export interface HistoryStep {
  id: string;
  time: string;
  mode: "direct" | "question";
  task: string;
  selection: Omit<Selection, "ids"> & { count: number };
  question?: string;
  insights: { text: string; detail: string; ids: number[]; view: ViewId }[];
  screenshots: string[]; // SVG data URLs of views at that step
}

/** history: rounds of saved steps. */
export interface Round {
  id: string;
  startedAt: string;
  endedAt?: string;
  task: string;
  steps: HistoryStep[];
}

export interface History {
  rounds: Round[];
}

/** rendered report slides. */
export interface Slide {
  title: string;
  html: string;
}
