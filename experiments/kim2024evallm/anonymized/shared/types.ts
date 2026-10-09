// Types named after design identifiers (see PLAN.md / README.md).

export type ModelName = "haiku" | "sonnet" | "opus";
export const MODELS: ModelName[] = ["haiku", "sonnet", "opus"];

/** r2 test inputs, r12 dataset items, r31 sampled inputs, r52 imported inputs */
export interface TextItem {
  id: string;
  text: string;
}

/** r3 criterion (also r15 library templates, r16/r18/r19 candidates) */
export interface Criterion {
  id: string;
  name: string;
  description: string;
}

/** r4 generation configuration */
export interface GenConfig {
  id: string;
  name: string;
  model: ModelName;
  system: string;
}

/** r5 run settings */
export interface RunSettings {
  repetitions: number;
  judgeModel: ModelName;
  concurrency: number;
}

/** r6 / r32 composed generation request */
export interface GenerationRequest {
  inputId: string;
  configId: string;
  rep: number;
  model: ModelName;
  system: string;
  prompt: string;
}

/** r7 / r33 / r53 output */
export interface Output {
  id: string;
  inputId: string;
  configId: string;
  rep: number;
  text: string;
}

/** r8 / r27 / r34 / r54 judge request: one per output, all criteria */
export interface JudgeRequest {
  outputId: string;
  task: string;
  input: string;
  output: string;
  criteria: Criterion[];
}

/** r9 / r28 / r35 / r55 evaluation of one output on one criterion */
export interface Evaluation {
  outputId: string;
  criterionId: string;
  score: number; // 1..5
  rationale: string;
  evidence: string[]; // quotes from the output (r23)
}

/** r10 / r56 */
export interface CriterionSummary {
  configId: string;
  criterionId: string;
  mean: number;
  passRate: number;
  n: number;
}

/** r11 / r57 */
export interface OutputScore {
  outputId: string;
  overall: number;
}

/** r17 */
export interface SuggestRequest {
  task: string;
  existing: Criterion[];
}

/** r25 */
export interface AlignItem {
  id: string;
  input: string;
  output: string;
}

/** r26 */
export type HumanGrade = "pass" | "fail";

/** r29 */
export interface Agreement {
  criterionId: string;
  n: number;
  agreement: number;
  kappa: number | null;
}

/** r30 */
export interface ExperimentSpec {
  configIds: string[];
  clusterIds: string[];
  perCluster: number;
  seed: number;
}

/** r36 */
export interface CellSummary {
  configId: string;
  cluster: string;
  criterionId: string;
  mean: number;
  passRate: number;
  n: number;
}

/** r40 */
export interface MetaVerdict {
  outputId: string;
  criterionId: string;
  agrees: boolean;
  suggestedScore: number;
  reason: string;
}

/** r41 */
export interface MetaSummary {
  criterionId: string;
  n: number;
  agreementRate: number;
  meanAbsDiff: number;
}

/** r48 */
export interface HistoryEntry {
  id: string;
  at: string;
  configs: GenConfig[];
  criteria: Criterion[];
  summaries: CriterionSummary[];
}

/** r51 */
export interface RestoredSetup {
  configs: GenConfig[];
  criteria: Criterion[];
}
