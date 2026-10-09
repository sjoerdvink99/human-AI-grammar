// Shared types. Names trace back to the identifiers in design.json.

/** One row of the dataset. */
export interface Row {
  id: string;
  fields: Record<string, string>;
  /** Human-confirmed label, written back by P5 [human modify]. */
  gold?: string;
}

/** r1: artifact tabular — the dataset. */
export interface Dataset {
  name: string;
  columns: string[];
  rows: Row[];
  textColumn: string;
  /** The fixed label set every categorical label must come from. */
  labels: string[];
}

/** r2 / r14 / r18: artifact record — one example handed to a model. */
export interface Example {
  id: string;
  text: string;
  fields: Record<string, string>;
}

/** A rule in the rubric tree. Children refine their parent. */
export interface Rule {
  id: string;
  criterion: string;
  label: string;
  children: Rule[];
}

/** r8: artifact graph — the rubric (a forest of rules). */
export interface Rubric {
  version: number;
  rules: Rule[];
}

/** r3 + r4 (and r15/r16, r19/r20 per row): model_1 output. */
export interface Labeling {
  rationale: string;
  label: string;
  /** Rule ids the labeler reports as applying (only when a rubric is in context). */
  matchedRuleIds: string[];
}

/** r11 + r12: model_1 refinement proposal. */
export interface Refinement {
  criterion: string;
  label: string;
  explanation: string;
}

/** r17: instruction record — test run configuration. */
export interface TestConfig {
  size: number;
  source: "all" | "gold" | "unlabeled";
  seed: number;
}

/** A few labeled rows of r1 passed as context to model_1. */
export interface GoldExample {
  text: string;
  label: string;
}
