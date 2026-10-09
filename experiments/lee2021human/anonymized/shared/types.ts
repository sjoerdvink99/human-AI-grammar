// Typed representations, named after the design identifiers (r1 … r19).
import type { CheckId } from './checks';

export type Row = Record<string, unknown>;
export type VegaLiteSpec = Record<string, any>;

/** r1 — artifact tabular: a corpus of charts, one row per chart. */
export interface CorpusRow {
  id: string;
  spec: VegaLiteSpec; // with inline data.values
  fieldMeta?: FieldMeta[];
}
/** r2 — label tabular: one quality label per corpus row. */
export interface CorpusLabel {
  id: string;
  quality: number; // 0 (poor) … 1 (good)
}
/** r3 — artifact tabular: feature table (id + one numeric column per feature). */
export type FeatureRow = { id: string } & Record<string, number | string>;

/** r4 — artifact numeric: learned linear quality model. */
export interface Weights {
  bias: number;
  weights: Record<string, number>;
  trainedAt: string;
  nTrain: number;
}

/** r7 — artifact tabular: field metadata. */
export interface FieldMeta {
  field: string;
  type: 'quantitative' | 'nominal' | 'ordinal' | 'temporal';
  description: string;
}

/** r9 / r10 — artifact numeric: named feature vectors. */
export type FeatureVector = Record<string, number>;

/** r11 — selection categorical*: chosen checks. */
export type SelectedChecks = CheckId[];

/** r12 / r13 / r14 — evaluation numeric: a score in [0,1] per check, plus overall. */
export interface Scores {
  perCheck: Partial<Record<CheckId, number>>;
  overall: number;
}

export type Verdict = 'pass' | 'warn' | 'fail';
/** r15 — label record. */
export interface Verdicts {
  perCheck: Partial<Record<CheckId, Verdict>>;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
}

/** r16 — artifact visual: annotated report (SVG markup). */
export interface Report {
  svg: string;
  specVersion: number;
}

/** r17 — label record: the human's annotation of a report. */
export interface HumanLabel {
  rating: number; // 1..5
  perCheck: Partial<Record<CheckId, 'agree' | 'disagree'>>;
  comment: string;
}

/** r19 — instruction record: a fix to apply to the spec. */
export interface Fix {
  op: 'set' | 'remove' | 'swap';
  path: string; // dot path into the spec, e.g. "encoding.color.scale.scheme"
  value?: unknown; // for 'swap': the other dot path

}

/** Example chart bundle used to start process 2. */
export interface Example {
  name: string;
  spec: VegaLiteSpec;
  data: Row[];
  fieldMeta: FieldMeta[];
}
