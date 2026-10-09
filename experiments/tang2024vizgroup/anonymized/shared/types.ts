// Representations of design "System X". Each type is named after its design identifier.

/** r1: prompt configuration (artifact record)* */
export interface PromptConfig {
  id: string;
  name: string;
  /** template; `{{input}}` is replaced with the example input */
  template: string;
  /** model alias used by the system under test */
  model: string;
}

/** r2: test example (artifact record)* */
export interface Example {
  id: string;
  input: string;
  reference?: string;
}

/** r3: output of running one config on one example (artifact record)* */
export interface RunOutput {
  id: string;
  configId: string;
  exampleId: string;
  output: string;
  latencyMs: number;
  outputLength: number;
  error?: string;
}

/** r4: label categorical — judge verdict, fixed set */
export const VERDICTS = ["pass", "partial", "fail"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** r6: results table row (artifact tabular). Topic is joined from r10 when available. */
export interface ResultRow {
  id: string; // = RunOutput.id
  configId: string;
  configName: string;
  exampleId: string;
  input: string;
  output: string;
  verdict: Verdict; // r4
  rationale: string; // r5
  latencyMs: number;
  outputLength: number;
  topic?: string; // r10
}

/** r9: name of a cluster (artifact language) */
export interface ClusterName {
  cluster: number;
  name: string;
  description: string;
}

/** Process 2 output bundle */
export interface TopicState {
  embeddings: Record<string, number[]>; // r7, by example id
  axes: string[];
  clusters: Record<string, number>; // r8, by example id
  clusterNames: ClusterName[]; // r9
  topicLabels: Record<string, string>; // r10, by example id
}

/** r12: group/color-by encoding (instruction categorical) */
export const GROUP_FIELDS = ["verdict", "topic", "configName"] as const;
export type GroupField = (typeof GROUP_FIELDS)[number];

export const NUMERIC_FIELDS = ["latencyMs", "outputLength"] as const;
export type NumericField = (typeof NUMERIC_FIELDS)[number];

/** Filter predicate inside a slice */
export interface SliceFilter {
  field: "verdict" | "topic" | "configName" | "exampleId" | "latencyMs" | "outputLength" | "id";
  op: "eq" | "neq" | "gte" | "lte" | "in";
  value: string | number | string[];
}

/** r17 / r24 / r25 / r26: slice specification (instruction record) */
export interface SliceSpec {
  id: string;
  name: string;
  filters: SliceFilter[];
  /** where the candidate came from */
  source: "chart" | "insight";
  /** r23 failure category, for insight suggestions */
  category?: FailureCategory;
  note?: string;
}

/** r16: chart selection (selection record) */
export interface ChartSelection {
  kind: "group" | "brush";
  groupField: GroupField;
  groupValue?: string;
  rowIds?: string[];
  xField?: NumericField;
  yField?: NumericField;
  xRange?: [number, number];
  yRange?: [number, number];
}

/** r27: executed slice (instruction record)* */
export interface SavedSlice extends SliceSpec {
  rowIds: string[];
  createdAt: string;
}

/** r18: group of rows (artifact record)* */
export interface Group {
  id: string;
  topic: string;
  configName: string;
  rowIds: string[];
}

/** r19: critique of a group (evaluation record)* */
export interface GroupCritique {
  groupId: string;
  score: number; // 1-5, 5 = excellent
  issues: string[];
}

/** r20: review of a critique (evaluation record)* */
export interface CritiqueReview {
  groupId: string;
  confirmed: boolean;
  severity: number; // 1-5, 5 = most severe
  reason: string;
}

/** r23 categories */
export const FAILURE_CATEGORIES = [
  "factual_error",
  "incomplete",
  "reasoning_error",
  "format_violation",
  "refusal",
  "verbosity",
  "other",
] as const;
export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export interface InsightState {
  groups: Group[]; // r18
  critiques: GroupCritique[]; // r19
  reviews: CritiqueReview[]; // r20
  selected: string[]; // r21 group ids
  summary: string; // r22
  categories: Record<string, FailureCategory>; // r23 by group id
  suggestions: SliceSpec[]; // r24
}

/** r28 / r29: metric specification (instruction record) */
export interface MetricSpec {
  id: string;
  name: string;
  field: "verdict" | NumericField;
  /** rate: share of rows where verdict == target; mean: average of numeric field */
  aggregate: "rate" | "mean";
  target?: string; // verdict value for rate
  threshold: number;
  direction: "gte" | "lte";
}
export interface SavedMetric extends MetricSpec {
  createdAt: string;
}

/** r30: metric table row (artifact tabular) */
export interface MetricRow {
  sliceId: string;
  sliceName: string;
  sliceKind: "slice" | "group";
  configName: string;
  metricId: string;
  metricName: string;
  value: number | null;
  n: number;
}

/** r32: failing cell (selection record)* */
export interface ThresholdFailure extends MetricRow {
  threshold: number;
  direction: "gte" | "lte";
}

export interface AppState {
  configs: PromptConfig[]; // r1
  examples: Example[]; // r2
  outputs: RunOutput[]; // r3
  verdicts: Record<string, Verdict>; // r4 by output id
  rationales: Record<string, string>; // r5 by output id
  table: ResultRow[]; // r6
  topics: TopicState | null; // r7–r10
  insights: InsightState | null; // r18–r24
  slices: SavedSlice[]; // r27
  metrics: SavedMetric[]; // r29
}

export interface JobStatus {
  name: string;
  running: boolean;
  step: string;
  progress: number; // 0..1
  error?: string;
}
