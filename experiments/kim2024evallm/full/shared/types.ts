// Representations from design.json. Names follow the design identifiers without their version suffix.

export type PromptId = 'A' | 'B';
export type Verdict = 'A' | 'B' | 'tie';

/** dataset_inputs, sampled_inputs, experiment_inputs, uploaded_inputs (artifact language)* */
export interface DatasetInput {
  id: string;
  text: string;
}

/** criteria, dictionary_criteria, selected_dictionary_criteria (instruction record)* */
export interface Criterion {
  id: string;
  name: string;
  description: string;
}

/** prompt_templates (instruction record)* — always the two prompts being compared. */
export interface PromptTemplate {
  id: PromptId;
  name: string;
  /** Template text; `{{input}}` is replaced by the sampled input. */
  text: string;
}

/** evaluation_settings (instruction record) */
export interface EvaluationSettings {
  generatorModel: string; // model_1
  evaluatorModel: string; // model_2
  trials: number;
}

/** experiment_settings (instruction record) */
export interface ExperimentSettings {
  sampleCount: number;
  trials: number;
  generatorModel: string; // model_1
  evaluatorModel: string; // model_2
  alternativeEvaluatorModel: string; // model_4, '' = none
}

/** generation_prompts, evaluation_prompts, review_prompts, validation_prompts, ... (instruction record)* */
export interface ComposedPrompt {
  system: string;
  user: string;
}

/** outputs (artifact language)* */
export interface Output {
  inputId: string;
  promptId: PromptId;
  text: string;
  error?: string;
}

/** evaluations (evaluation record)* — one judgment of one pair on one criterion in one trial. */
export interface Evaluation {
  inputId: string;
  criterionId: string;
  trial: number;
  evaluator: string; // model name
  scoreA: number; // 1..10
  scoreB: number; // 1..10
  winner: Verdict;
  explanation: string;
  evidenceA: string[]; // evidence_fragments, verbatim substrings of output A
  evidenceB: string[];
}

export type ConsistencyCategory = 'consistent' | 'inconsistent';

/** comparisons (evaluation record)* — aggregate over trials for one input × criterion. */
export interface Comparison {
  inputId: string;
  criterionId: string;
  winner: Verdict; // majority
  meanScoreA: number;
  meanScoreB: number;
  trials: number;
  consistency: ConsistencyCategory;
}

/** performance_overview (evaluation numeric)* — one entry per criterion. */
export interface CriterionPerformance {
  criterionId: string;
  A: number;
  B: number;
  tie: number;
  winRateA: number;
  winRateB: number;
  meanScoreA: number;
  meanScoreB: number;
}

/** test_retest_reliability (evaluation numeric)* */
export interface TestRetest {
  criterionId: string;
  percentConsistent: number;
  fleissKappa: number | null;
}

export type AgreementCategory = 'agree' | 'partial' | 'disagree';

/** inter_rater_comparisons (evaluation record)* */
export interface InterRaterComparison {
  inputId: string;
  criterionId: string;
  primary: Verdict;
  alternative: Verdict;
  category: AgreementCategory;
}

/** inter_rater_reliability (evaluation numeric)* */
export interface InterRaterReliability {
  criterionId: string;
  percentAgreement: number;
  fleissKappa: number | null;
}

/** revision_suggestions / selected_revisions (instruction record)* */
export interface RevisionSuggestion {
  id: string;
  kind: 'refine' | 'merge' | 'split';
  targetIds: string[];
  reason: string;
  proposed: { name: string; description: string }[];
}

export type JobStatus = 'running' | 'done' | 'error';

/** One round of process 1 (or process 15 when `source === 'upload'`). */
export interface Run {
  id: string;
  createdAt: string;
  source: 'generated' | 'upload';
  status: JobStatus;
  progress: { done: number; total: number; phase: string };
  error?: string;
  task: string;
  inputs: DatasetInput[];
  criteria: Criterion[];
  promptTemplates: PromptTemplate[];
  settings: EvaluationSettings;
  outputs: Output[];
  evaluations: Evaluation[];
  comparisons: Comparison[];
  performance: CriterionPerformance[];
}

/** validation_samples (artifact record)* */
export interface ValidationSample {
  id: string;
  input: string;
  outputA: string;
  outputB: string;
}

/** ground_truth_judgments (evaluation categorical)*: sampleId -> criterionId -> verdict */
export type GroundTruth = Record<string, Record<string, Verdict>>;

/** validation_accuracy (evaluation numeric)* */
export interface ValidationAccuracy {
  criterionId: string;
  correct: number;
  total: number;
  accuracy: number;
}

export interface ValidationState {
  samples: ValidationSample[];
  groundTruth: GroundTruth;
  status: JobStatus | 'idle';
  error?: string;
  evaluations: Evaluation[];
  accuracy: ValidationAccuracy[];
}

export interface Experiment {
  id: string;
  createdAt: string;
  status: JobStatus;
  progress: { done: number; total: number; phase: string };
  error?: string;
  task: string;
  settings: ExperimentSettings;
  criteria: Criterion[];
  promptTemplates: PromptTemplate[];
  inputs: DatasetInput[];
  outputs: Output[];
  evaluations: Evaluation[];
  comparisons: Comparison[];
  performance: CriterionPerformance[];
  testRetest: TestRetest[];
  alternativeEvaluations: Evaluation[];
  interRaterComparisons: InterRaterComparison[];
  interRaterReliability: InterRaterReliability[];
}

/** evaluation_sessions (artifact record)* */
export interface EvaluationSession {
  id: string;
  runId: string;
  createdAt: string;
  promptTemplates: PromptTemplate[];
  criteria: Criterion[];
  performance: CriterionPerformance[];
}

export interface DatasetState {
  inputs: DatasetInput[];
  clusters: number[]; // input_clusters, aligned with inputs
  embeddingMethod: string;
  status: 'empty' | 'embedding' | 'ready' | 'error';
  error?: string;
}

/** Human-edited state (owned by the UI, persisted on the server). */
export interface Editable {
  task: string;
  criteria: Criterion[];
  promptTemplates: PromptTemplate[];
  evaluationSettings: EvaluationSettings;
  sampledInputIds: string[];
}

export interface Workspace extends Editable {
  dataset: DatasetState;
  runs: Run[];
  sessions: EvaluationSession[];
  validation: ValidationState;
  experiments: Experiment[];
}
