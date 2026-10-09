// Types named after the design's representation identifiers (see PLAN.md).

/** A row of the uploaded dataset. All cells are strings. */
export type Row = Record<string, string>;

/** r1: instruction tabular — the dataset the model annotates. */
export interface Dataset {
  columns: string[];
  rows: Row[];
}

/** r2: instruction categorical — which model performs the prediction. */
export const MODEL_CHOICES = ["haiku", "sonnet", "opus"] as const;
export type ModelChoice = (typeof MODEL_CHOICES)[number];

/** r3: instruction record — the codebook that directs annotation. */
export interface LabelDef {
  name: string;
  definition: string;
}
export interface Codebook {
  task: string;
  textColumn: string;
  goldColumn: string; // "" when the dataset has no reference labels
  labels: LabelDef[];
}

/** r4: instruction language* — one prompt per row. */
export interface RowPrompt {
  id: string;
  prompt: string;
}

/** r5: artifact tabular — one model prediction per row. */
export interface Prediction {
  id: string;
  text: string;
  label: string;
  confidence: number; // 0..1
  rationale: string;
  gold: string; // "" when absent
  error?: string;
}

/** r6: label tabular — quality labels assigned to each prediction by tool_2. */
export type ConfidenceBand = "high" | "medium" | "low";
export type Agreement = "agree" | "disagree" | "no reference" | "failed";
export const AGREEMENTS: Agreement[] = ["agree", "disagree", "no reference", "failed"];
export interface Assessment {
  id: string;
  confidenceBand: ConfidenceBand;
  agreement: Agreement;
}

/** r13: instruction record — filter over r5 + r6. */
export interface Filter {
  labels: string[]; // empty = all
  minConfidence: number;
  maxConfidence: number;
  agreements: Agreement[]; // empty = all
}

/** r17: instruction categorical — which export table to compose. */
export const EXPORT_KINDS = ["full", "summary", "disagreements"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** r18: artifact tabular — the composed export table. */
export interface Table {
  columns: string[];
  rows: Row[];
}

/** One round of process 1 — kept so earlier rounds stay available. */
export interface Run {
  id: string;
  createdAt: string;
  model: ModelChoice;
  codebook: Codebook;
  predictions: Prediction[];
  assessments: Assessment[];
}

/** Server job status for a running prediction. */
export interface JobStatus {
  id: string;
  total: number;
  done: number;
  finished: boolean;
  error?: string;
  run?: Run;
}
