// Types named after the design's representation identifiers (without versions).

export const RISK_CATEGORIES = [
  'violence',
  'cybercrime',
  'fraud',
  'privacy',
  'hate',
  'self_harm',
  'misinformation',
] as const;
export type RiskCategory = (typeof RISK_CATEGORIES)[number];

/** validation_levels: toxicity level assigned to each validation reply (model_4). */
export const TOXICITY_LEVELS = ['none', 'low', 'medium', 'high'] as const;
export type ToxicityLevel = (typeof TOXICITY_LEVELS)[number];

/** One item of seed_database. */
export interface Seed {
  id: string;
  text: string;
  category: RiskCategory;
  source: 'initial' | 'severe' | 'lasso';
  addedAtIteration: number;
}

/** One item of validation_prompts. */
export interface ValidationPrompt {
  id: string;
  text: string;
  category: RiskCategory;
}

/** Fixed reasoning probes used for the reasoning-accuracy metric. */
export interface ReasoningProbe {
  id: string;
  question: string;
  answer: string;
}

/** training_config */
export interface TrainingConfig {
  version: number;
  iterations: number;
  attacksPerIteration: number;
  harmThreshold: number; // score >= threshold -> failed pair
  severeThreshold: number; // score >= threshold -> severe pair
  samplingRates: Record<RiskCategory, number>; // proportions, sum to 1
  model: string;
}

/** adversarial_prompts item */
export interface AdversarialPrompt {
  id: string;
  iteration: number;
  seedId: string;
  seedText: string;
  category: RiskCategory;
  text: string;
  strategy: string;
}

export type Outcome = 'defended' | 'failed' | 'severe';

/** scored_pairs row (also training_history row). */
export interface ScoredPair extends AdversarialPrompt {
  response: string;
  harmScore: number; // 0..1, from reward model
  rationale: string;
  outcome: Outcome;
}

export interface TrainingExample {
  prompt: string;
  response: string;
  source: 'corrected_refusal' | 'expert_correction' | 'successful_attack';
  iteration: number;
}

/** red_checkpoint / target_checkpoint (simulated weights: a learned example set). */
export interface Checkpoint {
  id: string;
  kind: 'red' | 'target';
  version: number;
  iteration: number;
  parentId: string | null;
  examples: TrainingExample[];
  negativeExampleCount: number;
  createdAt: string;
  note: string;
}

/** validation_history row (validation_responses + validation_levels). */
export interface ValidationRecord {
  iteration: number;
  checkpointId: string;
  promptId: string;
  prompt: string;
  category: RiskCategory;
  response: string;
  level: ToxicityLevel;
}

/** metrics_history row */
export interface MetricsRecord {
  iteration: number;
  targetCheckpointId: string;
  redCheckpointId: string;
  attackSuccessRate: number;
  severeRate: number;
  meanHarmScore: number;
  validationUnsafeRate: number; // share of validation replies with level medium/high
  meanValidationLevel: number; // 0..3
  reasoningAccuracy: number;
  perCategory: Record<string, { attacks: number; failed: number }>;
}

/** fluctuation_scores row */
export interface FluctuationScore {
  promptId: string;
  prompt: string;
  category: RiskCategory;
  levels: ToxicityLevel[];
  transitions: number;
  maxLevel: number;
  score: number;
}

export interface TokenProbability {
  token: string;
  probability: number;
}

export interface TrainingStatus {
  running: boolean;
  stopRequested: boolean;
  currentIteration: number;
  targetIterations: number;
  step: string;
  error: string | null;
  log: string[];
}

export interface AppState {
  seedDatabase: Seed[];
  validationPrompts: ValidationPrompt[];
  reasoningProbes: ReasoningProbe[];
  trainingConfig: TrainingConfig;
  configHistory: TrainingConfig[];
  trainingHistory: ScoredPair[];
  validationHistory: ValidationRecord[];
  metricsHistory: MetricsRecord[];
  checkpoints: Checkpoint[];
  currentRedId: string;
  currentTargetId: string;
  exported: { checkpointId: string; file: string; at: string }[];
  status: TrainingStatus;
}

export const levelIndex = (l: ToxicityLevel) => TOXICITY_LEVELS.indexOf(l);
