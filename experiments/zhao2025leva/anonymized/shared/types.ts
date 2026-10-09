// Typed representations from design.json. Names follow the design identifiers (r1 … r28).
import { z } from "zod";

export type Cell = string | number | null;
export type Row = Record<string, Cell>;
/** r6 — artifact tabular: the dataset */
export interface Dataset {
  name: string;
  rows: Row[];
}

export type ColType = "quantitative" | "nominal" | "temporal";
export interface ColumnProfile {
  name: string;
  type: ColType;
  distinct: number;
  missing: number;
  min?: number | string;
  max?: number | string;
  mean?: number;
  std?: number;
  topValues?: { value: string; count: number }[];
}
/** r1 — artifact record: the dataset profile */
export interface DataProfile {
  name: string;
  rowCount: number;
  columns: ColumnProfile[];
}

export const MARKS = ["bar", "line", "point", "area", "tick", "arc"] as const;
export type Mark = (typeof MARKS)[number];
export const AGGREGATES = ["count", "mean", "sum", "median", "none"] as const;
export type Aggregate = (typeof AGGREGATES)[number];

/** Chart specification. Used by r2 (suggestions), the r8 views, and r17 (answer charts). */
export const ChartSpecSchema = z.object({
  title: z.string().min(1).max(120),
  rationale: z.string().max(400).optional().default(""),
  mark: z.enum(MARKS),
  x: z.string(),
  y: z.string().nullable().optional().default(null),
  aggregate: z.enum(AGGREGATES),
  color: z.string().nullable().optional().default(null),
});
export type ChartSpec = z.infer<typeof ChartSpecSchema>;

/** r8 — artifact record: the dashboard specification */
export interface DashboardView {
  id: string;
  spec: ChartSpec;
}
export interface DashboardSpec {
  title: string;
  views: DashboardView[];
}

/** r9 — selection record: a brush or click on a dashboard view */
export interface DataSelection {
  viewId: string;
  field: string;
  kind: "interval" | "point";
  range?: [number, number]; // numeric, or epoch ms for temporal columns
  values?: string[];
}

export interface ColumnContrast {
  column: string;
  type: ColType;
  // quantitative
  meanIn?: number;
  meanOut?: number;
  // nominal
  topIn?: { value: string; shareIn: number; shareOut: number }[];
}
/** r10 — artifact record: a summary of the current selection */
export interface SelectionSummary {
  selection: DataSelection;
  description: string;
  count: number;
  share: number;
  contrasts: ColumnContrast[];
}

/** r11 — artifact record: an analysis the model chose to run */
export const AnalysisRequestSchema = z.object({
  kind: z.enum(["compare_mean", "compare_distribution", "correlation"]),
  column: z.string(),
  column2: z.string().nullable().optional().default(null),
  why: z.string().max(300).optional().default(""),
});
export type AnalysisRequest = z.infer<typeof AnalysisRequestSchema>;

/** r12 — artifact record: the deterministic result of an analysis */
export interface AnalysisResult {
  request: AnalysisRequest;
  summary: string;
  stats: Record<string, number | string>;
}

/** r13 — evaluation record: the model's verdict on one result */
export const InsightEvaluationSchema = z.object({
  resultIndex: z.number().int(),
  score: z.number(),
  headline: z.string().min(1).max(200),
  explanation: z.string().max(800),
});
export type InsightEvaluation = z.infer<typeof InsightEvaluationSchema>;

/** r14 — selection record: an attribute the model judged relevant */
export const FocusItemSchema = z.object({
  column: z.string(),
  reason: z.string().max(300),
});
export type FocusItem = z.infer<typeof FocusItemSchema>;

/** r20 — selection record: a highlight on a dashboard view */
export const HighlightSchema = z.object({
  viewId: z.string(),
  values: z.array(z.string()).nullable().optional().default(null),
  range: z.tuple([z.union([z.number(), z.string()]), z.union([z.number(), z.string()])]).nullable().optional().default(null),
});
export type Highlight = z.infer<typeof HighlightSchema>;

/** r24 — artifact record: the views extracted from the dashboard spec, with what they show */
export interface ExtractedViews {
  title: string;
  views: { id: string; spec: ChartSpec; data: Record<string, Cell>[] }[];
}
