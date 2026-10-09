// Typed application state. Names follow the design's identifiers (without versions).

export const JOINTS = [
  "head",
  "spine_shoulder",
  "spine_base",
  "shoulder_left",
  "elbow_left",
  "wrist_left",
  "shoulder_right",
  "elbow_right",
  "wrist_right",
] as const;
export type Joint = (typeof JOINTS)[number];
export type Vec3 = [number, number, number];
export type Side = "left" | "right";

export const EXERCISES = {
  forward_reach: "Forward reach (shoulder flexion)",
  lateral_raise: "Lateral raise (shoulder abduction)",
} as const;
export type Exercise = keyof typeof EXERCISES;

/** One motion recording: rows = frames, columns = joint x/y/z (tabular). */
export interface Motion {
  side: Side; // which arm performs the exercise
  fps: number;
  frames: Record<Joint, Vec3>[];
}

export const DIMENSIONS = ["range_of_motion", "smoothness", "compensation"] as const;
export type Dimension = (typeof DIMENSIONS)[number];
export const DIMENSION_LABELS: Record<Dimension, string> = {
  range_of_motion: "Range of motion",
  smoothness: "Smoothness",
  compensation: "Compensation",
};
export type QualityLabel = "normal" | "impaired";

/** The fixed set of kinematic features (categorical domain for salient/selected features). */
export const FEATURES = [
  "max_arm_elevation",
  "elbow_angle_at_peak",
  "hand_height_max",
  "trunk_tilt_max",
  "shoulder_elevation_max",
  "velocity_peaks",
  "normalized_jerk",
  "movement_time",
  "path_ratio",
] as const;
export type Feature = (typeof FEATURES)[number];
export const FEATURE_INFO: Record<Feature, { label: string; unit: string; description: string }> = {
  max_arm_elevation: { label: "Max arm elevation", unit: "°", description: "Largest angle between upper arm and the downward vertical" },
  elbow_angle_at_peak: { label: "Elbow angle at peak", unit: "°", description: "Elbow angle when the arm is highest (180° = straight)" },
  hand_height_max: { label: "Max hand height", unit: "cm", description: "Highest wrist position relative to the resting shoulder" },
  trunk_tilt_max: { label: "Max trunk tilt", unit: "°", description: "Largest lean of the trunk away from vertical" },
  shoulder_elevation_max: { label: "Shoulder hiking", unit: "cm", description: "Largest rise of the moving shoulder relative to the trunk" },
  velocity_peaks: { label: "Velocity peaks", unit: "", description: "Number of sub-movements in the wrist speed profile" },
  normalized_jerk: { label: "Normalised jerk", unit: "log", description: "Log dimensionless jerk of the wrist (higher = less smooth)" },
  movement_time: { label: "Movement time", unit: "s", description: "Time the wrist is moving" },
  path_ratio: { label: "Path ratio", unit: "", description: "Wrist path length relative to the ideal out-and-back path" },
};

/** (affected_features / unaffected_features: artifact numeric) */
export type FeatureVector = Record<Feature, number>;

/** One patient session: (affected_motion + unaffected_motion + exercise_video). */
export interface PatientSession {
  id: string;
  patient: string;
  exercise: Exercise;
  createdAt: string;
  affected_motion: Motion;
  unaffected_motion: Motion;
  exercise_video: VideoRef;
}
export interface VideoRef {
  /** URL of an uploaded video; null means the skeleton replay is the video. */
  url: string | null;
  filename: string | null;
}

/** (training_annotations: label tabular) — one row. */
export interface TrainingAnnotation extends Record<Dimension, QualityLabel> {
  session_id: string;
}
export interface TrainingSession {
  session_id: string;
  exercise: Exercise;
  affected_motion: Motion;
  unaffected_motion: Motion;
}

/** (training_features: artifact tabular) */
export interface FeatureTable {
  columns: string[];
  rows: { session_id: string; values: number[] }[];
  mean: number[];
  std: number[];
}

/** (assessment_model: artifact numeric) — a logistic scorer per dimension over z-scored columns. */
export interface AssessmentModel {
  trainedAt: string;
  columns: string[];
  mean: number[];
  std: number[];
  dimensions: Record<Dimension, { bias: number; weights: number[] }>;
  rationale: string;
  trainingAccuracy: Record<Dimension, number>;
  nTraining: number;
}

/** (assessment_rules: artifact formal) */
export interface RulesVersion {
  version: number;
  text: string;
  createdAt: string;
  note: string;
}

/** (salient_features: selection categorical)* */
export interface SalientFeature {
  feature: Feature;
  dimension: Dimension;
  reason: string;
}

/** (ml_scores / hybrid_scores: evaluation numeric) — P(normal) per dimension. */
export type DimensionScores = Record<Dimension, number>;

/** (rule_scores: evaluation numeric) */
export interface RuleScores {
  scores: Record<Dimension, number | null>;
  firings: { name: string; dimension: Dimension; feature: Feature; degree: number; weight: number; lhs: number; rhs: number; text: string }[];
}

/** (quality_predictions: label record) */
export type QualityPrediction = Record<Dimension, { label: QualityLabel; confidence: number }>;

/** (therapist_assessment: label record) */
export interface TherapistAssessment {
  labels: Record<Dimension, QualityLabel | null>;
  notes: string;
  savedAt: string;
}

/** (feature_feedback: instruction record) */
export interface FeatureFeedback {
  feature: Feature;
  dimension: Dimension;
  action: "disable" | "enable" | "set_threshold" | "set_weight";
  operator?: "<" | ">";
  threshold?: number;
  relative?: boolean; // threshold × unaffected value
  weight?: number;
  comment?: string;
}

/** One round of scoring for a session (process 2 initial round, process 4 later rounds). */
export interface Round {
  index: number;
  rulesVersion: number;
  feedback: FeatureFeedback | null;
  rule_scores: RuleScores;
  hybrid_scores: DimensionScores;
  quality_predictions: QualityPrediction;
  createdAt: string;
}

/** (analysis_view: artifact visual) — the view model the front end renders. */
export interface AnalysisView {
  sessionId: string;
  patient: string;
  exercise: Exercise;
  side: Side;
  exercise_video: VideoRef;
  affected_features: FeatureVector;
  unaffected_features: FeatureVector;
  salient_features: SalientFeature[];
  ml_scores: DimensionScores;
  rules: RulesVersion;
  rounds: Round[];
  alpha: number;
}

export interface Assessment {
  sessionId: string;
  affected_features: FeatureVector;
  unaffected_features: FeatureVector;
  salient_features: SalientFeature[];
  ml_scores: DimensionScores;
  modelRationale: string;
  rounds: Round[];
  analysis_view: AnalysisView;
  therapist_assessment: TherapistAssessment | null;
}
