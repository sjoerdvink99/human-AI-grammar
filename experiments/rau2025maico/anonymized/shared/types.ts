// Types named after the design's identifiers (see PLAN.md / README.md).

/** r1 — artifact formal: the seed program. */
export interface Seed {
  code: string;
  /** Where the seed came from: typed by the user (r1_1) or picked from a run (r1_2). */
  origin: 'user' | { fromRun: string };
}

/** r2 — instruction record: the generation request. */
export interface GenRequest {
  instruction: string;
  count: number;
  /** JSON-encoded list of argument arrays, e.g. [["Hello World"],["a b"]]. */
  examples: unknown[][];
}

/** r3 / r19 — artifact formal*: one program in the collection. */
export interface Variant {
  id: string;
  code: string;
  round: number;
  origin: 'seed' | 'model' | 'crossover' | 'edit';
  parents?: string[];
  parseError?: string;
}

/** r4 — artifact tabular: one row per variant. */
export interface FeatureRow {
  id: string;
  loc: number;
  statements: number;
  complexity: number;
  tokens: number;
  loops: number;
  usesRegex: boolean;
  calls: string[];
}
export const NUMERIC_FEATURES = ['loc', 'statements', 'complexity', 'tokens', 'loops', 'simToSeed'] as const;
export type NumericFeature = (typeof NUMERIC_FEATURES)[number];

/** r5 — artifact tabular: pairwise similarity table. */
export interface MatchRow {
  a: string;
  b: string;
  sim: number;
}
export interface MatchTable {
  rows: MatchRow[];
  simToSeed: Record<string, number>;
}

/** r6 / r23 — artifact spatial. */
export interface Point {
  id: string;
  x: number;
  y: number;
}

/** r7 — instruction record: scatter encoding. */
export interface ScatterSpec {
  colorBy: NumericFeature | 'usesRegex' | 'round' | 'none';
  sizeBy: NumericFeature | 'none';
  showLabels: boolean;
}

/** r12 / r29 — artifact formal*: an executed program with its results. */
export interface RunResult {
  input: unknown[];
  output?: string;
  error?: string;
  ms: number;
}
export interface Run {
  id: string;
  code: string;
  results: RunResult[];
}

/** r13 — instruction record: grouping rule. */
export interface GroupSpec {
  method: 'medoids' | 'threshold' | 'feature';
  k: number;
  threshold: number;
  feature: 'usesRegex' | 'calls' | 'loops';
}

/** r17 — artifact tabular. */
export interface GroupStat {
  group: string;
  size: number;
  means: Record<NumericFeature, number>;
}

/** r20 — artifact tabular. */
export interface StatementRow {
  programId: string;
  index: number;
  text: string;
  key: string;
}
/** r21 — artifact tabular. */
export interface StatementMatch {
  key: string;
  text: string;
  programs: string[];
  meanIndex: number;
}
/** r22 — artifact graph. */
export interface StmtGraph {
  nodes: { key: string; text: string; count: number }[];
  edges: { from: string; to: string; weight: number }[];
}
/** r24 — instruction record. */
export interface GraphSpec {
  minEdgeWeight: number;
  showLabels: boolean;
  minNodeCount: number;
}

/** r30 — instruction record: a bulk edit. */
export interface EditSpec {
  find: string;
  replace: string;
  regex: boolean;
  scope: 'all' | 'picked';
}
