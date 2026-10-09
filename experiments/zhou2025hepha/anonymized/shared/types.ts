// Types named after the design identifiers (rN without version suffix).
// See PLAN.md / README.md for the mapping.

/** r1 — one dataset image (artifact visual, collection). */
export interface ImageItem {
  id: string;
  file: string; // file name under data/images
  name: string; // original name
}

/** r2 — a reference / exemplar image (artifact visual, collection). Optional label hint. */
export interface ReferenceImage {
  id: string;
  file: string;
  name: string;
  label?: string;
}

/** r3 — label categorical*: the label vocabulary plus known (gold) labels attached to images. */
export interface Labels {
  vocabulary: string[];
  gold: Record<string, string>; // imageId -> label
}

export type AttrType = "categorical" | "boolean" | "number";

/** r4 — attribute specification (instruction record). */
export interface AttributeSpec {
  goal: string;
  attributes: { name: string; type: AttrType; values?: string[]; description?: string }[];
}

/** r5 — extraction settings (instruction record). */
export interface ExtractionConfig {
  maxAttributes: number;
  allowNewAttributes: boolean;
  batchSize: number;
  notes: string;
}

/** r7 — one attribute definition of the extracted schema (artifact record). */
export interface AttributeDef {
  name: string;
  type: AttrType;
  values?: string[];
  description: string;
  origin: "user" | "model";
}

export type AttrValue = string | number | boolean | null;

/** r6 — one attribute record per image (artifact record). */
export interface AttributeRecord {
  imageId: string;
  values: Record<string, AttrValue>;
  issues?: string[]; // validation problems found in the model output
}

/** r10 parsed form. The source text is the formal artifact. */
export type Op = "=" | "!=" | ">" | "<" | ">=" | "<=";
export interface Condition {
  attr: string;
  op: Op;
  value: string | number | boolean;
}
export interface Rule {
  conditions: Condition[];
  label: string;
  line: number;
}

/** r12 — per-rule metrics (evaluation numeric). */
export interface RuleMetrics {
  rule: number; // index into rules
  fires: number; // images matching the rule's conditions
  wins: number; // images where this rule decided the label (first match)
  coverage: number; // wins / total images
  trainCovered: number | null; // human-labelled images decided by this rule (null if no r9 in state)
  trainPrecision: number | null;
  goldCovered: number; // gold-labelled images decided by this rule
  goldPrecision: number | null;
}
export interface OverallMetrics {
  total: number;
  covered: number;
  coverage: number;
  trainAccuracy: number | null;
  goldAccuracy: number | null;
  goldCount: number;
}
export interface Evaluation {
  rules: RuleMetrics[];
  overall: OverallMetrics;
}

/** r13 — a suggested image to look at next (selection record). */
export interface Suggestion {
  imageId: string;
  reason: "disagrees-with-human" | "disagrees-with-gold" | "conflict" | "uncovered" | "weak-rule";
  score: number;
  detail: string;
}

/** r15 — per-condition diagnostics (evaluation numeric). */
export interface ConditionDiagnostic {
  rule: number;
  condition: number; // index; -1 = whole rule removed
  text: string;
  winsWithout: number;
  deltaWins: number;
  goldAccuracyWithout: number | null;
  deltaGoldAccuracy: number | null;
}

/** One pass of generate -> assign -> evaluate (-> select). Kept for comparison. */
export interface Round {
  n: number;
  createdAt: string;
  origin: "learned" | "edited";
  humanLabels: Record<string, string> | null; // r9 version used (null for edited rounds: r9 not in state)
  rulesSource: string; // r10
  ruleLabels: Record<string, string>; // r11: imageId -> label | "?"
  firedBy: Record<string, number[]>; // imageId -> indices of matching rules
  evaluation: Evaluation; // r12
  suggestions: Suggestion[] | null; // r13
}

export interface ExtractionStatus {
  phase: "idle" | "schema" | "records" | "done" | "error";
  done: number;
  total: number;
  message?: string;
  startedAt?: string;
}

export interface Project {
  images: ImageItem[]; // r1
  references: ReferenceImage[]; // r2
  labels: Labels; // r3
  attributeSpec: AttributeSpec; // r4
  extractionConfig: ExtractionConfig; // r5
  schema: AttributeDef[]; // r7
  records: AttributeRecord[]; // r6
  humanLabels: Record<string, string>; // r9 current version
  rounds: Round[];
  currentRound: number; // index into rounds, -1 if none
  extraction: ExtractionStatus;
}
