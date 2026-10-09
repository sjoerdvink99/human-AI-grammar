// Typed application state, named after the design's identifiers (version suffix dropped).

/** r1 — instruction language: the user's analysis question. */
export type R1Question = string;

/** r2 — instruction record: analysis settings. */
export interface R2Settings {
  datasetId: string;
  audience: string;
  tone: "neutral" | "playful" | "formal" | "punchy";
  numCandidates: number;
  focusColumns: string[];
}

/** r3 — artifact language*: example insight sentences. */
export type R3Examples = string[];

/** r4 — instruction language: composed analyst prompt. */
export type R4Prompt = string;

export type FilterOp = "=" | "!=" | ">" | ">=" | "<" | "<=";
export const FILTER_OPS: FilterOp[] = ["=", "!=", ">", ">=", "<", "<="];
export type Agg = "count" | "sum" | "mean" | "median" | "min" | "max";
export const AGGS: Agg[] = ["count", "sum", "mean", "median", "min", "max"];

/** r5 — artifact record*: an analysis spec the tool can execute. */
export interface AnalysisSpec {
  id: string;
  title: string;
  rationale: string;
  filters: { column: string; op: FilterOp; value: string | number }[];
  groupBy: string | null;
  agg: Agg;
  metricColumn: string | null; // null only for count
  sort: "asc" | "desc";
  limit: number;
}

/** r6 — artifact record*: the result of executing one spec. */
export interface ExecResult {
  specId: string;
  title: string;
  description: string; // e.g. "mean quantity by store where weather = Rainy"
  rows: { group: string; value: number; n: number }[];
  overall: { value: number; n: number };
  error?: string;
}

/** r7 / r9 / r11 items — artifact language, carried with a stable id. */
export interface InsightText {
  id: string; // = spec id it came from
  text: string;
}

/** r8 — evaluation numeric*: metric vector per insight. */
export interface InsightScores {
  id: string;
  conciseness: number; // 0..1
  readability: number; // 0..1
  specificity: number; // 0..1
  novelty: number; // 0..1
  keyword: number; // 0..1 (1 if no keyword requested)
  total: number;
}

/** r10 — instruction record: user ranking criteria. */
export interface R10RankSpec {
  weights: { conciseness: number; readability: number; specificity: number; novelty: number };
  keyword: string;
}

export const DEFAULT_RANK_SPEC: R10RankSpec = {
  weights: { conciseness: 1, readability: 1, specificity: 1, novelty: 1 },
  keyword: "",
};

/** r13 — artifact record: storyboard for the data comic. */
export interface Storyboard {
  title: string;
  style: string;
  palette: string[];
  panels: { id: string; caption: string; scene: string }[];
}

/** r14 — selection language*: passages chosen for illustration. */
export interface Selection {
  id: string;
  source: "panel" | "story";
  text: string;
  caption: string;
}

/** r15 — instruction language*: one prompt per selection. */
export interface IllustrationPrompt {
  id: string;
  caption: string;
  prompt: string;
}

/** r16 — artifact visual*: one SVG per prompt. */
export interface Illustration {
  id: string;
  caption: string;
  prompt: string;
  svg: string;
  error?: string;
}

/** r17 — artifact visual: composition of illustrations into one strip. */
export interface Composition {
  title: string;
  layout: "row" | "grid2" | "column";
  items: { illustrationId: string; caption: string }[];
}

export interface DatasetInfo {
  id: string;
  name: string;
  rowCount: number;
  columns: { name: string; type: "number" | "string" | "boolean"; examples: string[] }[];
}
