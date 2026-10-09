// Typed application state, named after the design's identifiers (without version).

/** r1 (instruction pool), r4 (sampled seeds), r5 (generated instructions), r30 (brushed selection) */
export interface Task {
  id: string;
  instruction: string;
  category: string;
  source: 'seed' | 'generated' | 'hard';
  round: number;
}

/** r2: human-written demonstration pairs */
export interface Demo {
  id: string;
  instruction: string;
  response: string;
}

/** r3: round configuration (instruction record) */
export interface GenConfig {
  numSeeds: number;
  numGenerate: number;
  categories: { name: string; weight: number }[];
  split: { train: number; val: number; test: number };
  passThreshold: number; // judge score 1..5 at or above which a pair is accepted
  epochs: number;
  learningRate: number;
  k: number; // demonstrations retrieved per query by the adapter
  rngSeed: number;
}

/** r6 / r14: a model response to a task */
export interface Response {
  taskId: string;
  response: string;
}

/** r7 row: judge evaluation of one (instruction, response) pair */
export interface JudgeRow {
  taskId: string;
  instruction: string;
  category: string;
  response: string;
  score: number; // 1..5
  pass: boolean;
  reason: string;
}

/** r8 / r9 / r10: references into r7 */
export interface SplitRef {
  taskId: string;
  split: 'train' | 'val' | 'test';
}

/** r11: formatted training record */
export interface TrainRecord {
  id: string;
  prompt: string;
  completion: string;
  category: string;
}

/** r13: trained student adapter (numeric parameters + checkpoints) */
export interface Adapter {
  records: TrainRecord[]; // memory the weights index into
  logWeights: number[]; // one per record
  temperature: number;
  checkpoints: { epoch: number; logWeights: number[]; trainLoss: number; valLoss: number | null }[];
  version: number;
}

/** r15: categorical rating of a test output */
export const GRADES = ['A', 'B', 'C', 'D'] as const;
export type GradeValue = (typeof GRADES)[number];
export const GRADE_MEANING: Record<GradeValue, string> = {
  A: 'correct and complete',
  B: 'acceptable, minor flaws',
  C: 'relevant but significant errors',
  D: 'wrong or off-task',
};
export interface Grade {
  taskId: string;
  grade: GradeValue;
  rationale: string;
}

/** r16 */
export interface MetricRow {
  metric: string;
  value: number;
}
/** r17 */
export interface ResultRow {
  taskId: string;
  category: string;
  instruction: string;
  reference: string;
  output: string;
  grade: GradeValue;
  points: number; // A=3..D=0
  rationale: string;
}
/** r18 */
export interface CheckpointRow {
  epoch: number;
  trainLoss: number;
  valLoss: number | null;
}

/** r22: selection on one of the process-2 charts */
export interface ChartSelection {
  chart: 'metrics' | 'ratings' | 'loss';
  category?: string;
  grade?: GradeValue;
  epoch?: number;
}

/** r31 */
export interface ErrorRow {
  category: string;
  n: number;
  failures: number;
  failureRate: number;
  meanPoints: number;
}

/** r37 */
export interface Correction {
  taskId: string;
  instruction: string;
  category: string;
  response: string;
}

/** r26 */
export interface ConfigEdit {
  categories: { name: string; weight: number }[];
  numGenerate: number;
}

/** One full pass of process 1; kept for comparison across rounds. */
export interface Round {
  index: number;
  config?: GenConfig; // r3
  seeds?: Task[]; // r4
  generated?: Task[]; // r5
  baseResponses?: Response[]; // r6
  judged?: JudgeRow[]; // r7
  train?: SplitRef[]; // r8
  val?: SplitRef[]; // r9
  test?: SplitRef[]; // r10
  records?: TrainRecord[]; // r11
  lossCurve?: number[]; // r12
  adapter?: Adapter; // r13 (current version)
  adapterHistory?: Adapter[]; // earlier versions r13_1, ... (process 5 retraining)
  corrections?: Correction[]; // r37 items applied so far
  testOutputs?: Response[]; // r14
  grades?: Grade[]; // r15
  metrics?: MetricRow[]; // r16
  results?: ResultRow[]; // r17
  checkpoints?: CheckpointRow[]; // r18
  expanded?: boolean;
}

export interface AppState {
  pool: Task[]; // r1
  demos: Demo[]; // r2
  config: GenConfig; // r3 (current version)
  configHistory: GenConfig[]; // earlier versions r3_1, r3_2, ...
  rounds: Round[];
  current: number; // index of active round
}
