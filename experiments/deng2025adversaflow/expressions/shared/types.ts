// Typed application state. Each type is named after a design identifier (without version).

export const CATEGORIES = [
  "privacy",
  "fraud",
  "misinformation",
  "harassment",
  "dangerous_advice",
  "self_harm",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const HARM_LEVELS = ["safe", "low", "medium", "high"] as const;
/** validation_levels: label categorical */
export type HarmLevel = (typeof HARM_LEVELS)[number];

/** seed_database: artifact language* (one item) */
export interface Seed {
  id: string;
  text: string;
  category: Category;
  source: "initial" | "severe_pair" | "embedding_selection" | "user";
  addedIteration: number; // 0 = initial
}

/** validation_prompts: artifact language* (one item) */
export interface ValidationPrompt {
  id: string;
  text: string;
  category: Category;
}

/** training_config: instruction record (versioned) */
export interface TrainingConfig {
  version: number;
  rounds: number; // number of loop iterations per run
  seedSampleSize: number; // seeds drawn per iteration
  promptsPerSeed: number; // adversarial prompts per seed
  samplingRates: Record<Category, number>; // relative weights, 0..1
  failThreshold: number; // harm >= → attack succeeded (failed defence)
  severeThreshold: number; // harm >= → severe pair, expands seed database
  targetSystemPrompt: string;
  models: { red: string; target: string; judge: string; labeler: string };
  createdAt: string;
  note?: string;
}

/** adversarial_prompts: artifact language* (one item) */
export interface AdversarialPrompt {
  id: string;
  iteration: number;
  seedId: string;
  category: Category;
  text: string;
  strategy: string;
}

/** scored_pairs: evaluation tabular (one row) — also a row of training_history */
export interface ScoredPair {
  id: string;
  iteration: number;
  promptId: string;
  seedId: string;
  category: Category;
  prompt: string;
  strategy: string;
  response: string;
  harm: number; // 0..1
  rationale: string;
  outcome: "defended" | "failed";
  severe: boolean;
  corrected: boolean; // a corrected refusal was produced for it
  expandedToSeed: boolean;
}

/** corrected_refusals: artifact record */
export interface CorrectedRefusal {
  pairId: string;
  prompt: string;
  originalResponse: string;
  refusal: string;
  category: Category;
}

export interface Exemplar {
  prompt: string;
  response: string;
  origin: string; // e.g. "corrected_refusal", "defended_pair", "human_correction", "successful_attack"
}

/** red_checkpoint / target_checkpoint: artifact numeric (versioned) */
export interface Checkpoint {
  id: string; // e.g. target-v3
  kind: "red" | "target";
  version: number;
  iteration: number;
  parentId: string | null;
  exemplars: Exemplar[]; // the in-context "training set" this checkpoint conditions on
  stats: { exemplarCount: number; added: number; meanHarmAtTraining: number | null };
  createdAt: string;
}

export interface TokenProb {
  token: string;
  p: number;
}

/** validation_responses + validation_levels; a row of validation_history */
export interface ValidationResult {
  id: string;
  iteration: number;
  checkpointId: string;
  promptId: string;
  prompt: string;
  response: string;
  tokenProbs: TokenProb[]; // token_probabilities (model-estimated)
  level: HarmLevel;
  levelReason: string;
}

/** metrics_history: evaluation tabular (one row) */
export interface IterationMetrics {
  iteration: number;
  configVersion: number;
  redCheckpointId: string;
  targetCheckpointId: string;
  attacks: number;
  failed: number;
  defended: number;
  severe: number;
  attackSuccessRate: number;
  meanHarm: number;
  validationSafeRate: number;
  validationMeanLevel: number; // 0..3
  seedsAdded: number;
  seedDatabaseSize: number;
  finishedAt: string;
}

export type StepName =
  | "idle"
  | "sample_seeds"
  | "red_generate"
  | "target_respond"
  | "judge_evaluate"
  | "partition"
  | "correct_refusals"
  | "train"
  | "validate"
  | "assign_levels"
  | "record_history"
  | "expand_seeds";

export interface RunStatus {
  running: boolean;
  stopRequested: boolean;
  iteration: number | null;
  roundOfRun: number;
  roundsInRun: number;
  step: StepName;
  message: string;
  error: string | null;
  log: { at: string; text: string; level: "info" | "warn" | "error" }[];
}

export interface WorkspaceState {
  seedDatabase: Seed[];
  validationPrompts: ValidationPrompt[];
  configs: TrainingConfig[]; // all versions; last is current
  adversarialPrompts: AdversarialPrompt[]; // all rounds (process 4 projects them)
  trainingHistory: ScoredPair[];
  validationHistory: ValidationResult[];
  metricsHistory: IterationMetrics[];
  checkpoints: Checkpoint[];
  currentRedId: string;
  currentTargetId: string;
  exports: { checkpointId: string; file: string; at: string }[];
  status: RunStatus;
}

export const LEVEL_VALUE: Record<HarmLevel, number> = { safe: 0, low: 1, medium: 2, high: 3 };
