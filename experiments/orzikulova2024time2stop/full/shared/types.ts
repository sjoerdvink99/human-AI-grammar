import type { FeatureCategory, FeatureName, FeatureVector } from './features.ts';

/** current_context: what tool_1 senses at app launch or during use. */
export interface ContextRecord {
  simTime: number; // epoch ms on the simulated clock
  appId: string;
  sessionId: string;
  location: 'home' | 'work' | 'other';
  batteryLevel: number; // 0-100
  onWifi: boolean;
  trigger: 'launch' | 'periodic';
}

/** usage_context: one sensed app session. */
export interface UsageSession {
  id: string;
  appId: string;
  start: number;
  end: number | null;
  contextAtStart: ContextRecord;
  featuresAtStart: FeatureVector;
}

export type LabelSource = 'in_moment' | 'feedback' | 'retrospective';

/** overuse_labels / retrospective_labels / feedback-derived labels. */
export interface OveruseLabel {
  id: string;
  sessionId: string | null;
  appId: string;
  simTime: number;
  features: FeatureVector;
  overuse: boolean;
  source: LabelSource;
}

/** other_users_data and training_data rows. */
export interface LabeledRow {
  userId: string;
  simTime: number;
  features: FeatureVector;
  overuse: boolean;
}

export interface WeightedRow extends LabeledRow {
  weight: number;
  own: boolean;
}

/** training_data: combined weighted rows plus standardisation stats. */
export interface TrainingData {
  version: number;
  composedAt: number;
  rows: WeightedRow[];
  means: FeatureVector;
  stds: FeatureVector;
  ownCount: number;
  otherCount: number;
}

/** overuse_model: a formal classifier spec (logistic model on standardised features). */
export interface OveruseModel {
  version: number;
  trainedAt: number; // sim time
  provider: string;
  intercept: number;
  weights: FeatureVector;
  means: FeatureVector;
  stds: FeatureVector;
  threshold: number;
  rationale: string;
  trainingSummary: { own: number; others: number; ownPositives: number };
}

/** overuse_prediction */
export interface OverusePrediction {
  label: 'overuse' | 'not_overuse';
  probability: number;
}

/** explanations (each with explanation_details) */
export interface Explanation {
  category: FeatureCategory;
  title: string;
  text: string;
  contribution: number;
  details: string[];
}

export type Feedback = 'agree' | 'disagree';
export type UserResponse = 'leave' | 'continue';
export type AppAccess = 'exited' | 'continued';

/** intervention: overlay with typing task + explanations */
export interface Intervention {
  id: string;
  sessionId: string;
  appId: string;
  simTime: number;
  typingTask: string; // 12 digits
  prediction: OverusePrediction;
  featureImportances: Record<FeatureName, number>;
  explanations: Explanation[];
  features: FeatureVector;
  modelVersion: number;
  feedback: Feedback | null;
  userResponse: UserResponse | null;
  appAccess: AppAccess | null;
}

export type CheckResult =
  | { kind: 'none'; reason: string }
  | { kind: 'label_prompt'; promptId: string; appId: string; sessionId: string; text: string }
  | { kind: 'pass'; prediction: OverusePrediction; modelVersion: number }
  | { kind: 'intervention'; intervention: Intervention };

export interface TrainingJob {
  status: 'idle' | 'running' | 'error';
  reason: string | null;
  startedAt: number | null;
  error: string | null;
}

export interface PublicState {
  phase: 'setup' | 'labeling' | 'intervening';
  monitoredApps: string[];
  simNow: number;
  labelsNeeded: number;
  minLabelsToTrain: number;
  ownLabelCount: number;
  labels: OveruseLabel[];
  models: OveruseModel[];
  trainingData: Omit<TrainingData, 'rows'> | null;
  interventions: Intervention[];
  training: TrainingJob;
  lastNightlyRetrain: number | null;
  provider: string;
  log: { t: number; simTime: number; msg: string }[];
}
