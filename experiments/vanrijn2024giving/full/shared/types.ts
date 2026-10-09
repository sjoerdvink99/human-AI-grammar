// Types shared by server and web. Names follow the design's identifiers (without version suffix).

export const EFFECTS = ['none', 'robotic', 'metallic', 'echo', 'reverb', 'chorus', 'telephone'] as const;
export type Effect = (typeof EFFECTS)[number];

export const LATENT_DIMS = 5;
/** Grid of values a participant can choose from for a latent voice dimension. */
export const LATENT_GRID = [-2, -1.33, -0.67, 0, 0.67, 1.33, 2];
export const SPEED_GRID = [0.7, 0.8, 0.9, 1.0, 1.1, 1.25, 1.4];

/** robot_images: one picture of a robot. */
export interface Robot {
  id: string;
  name: string;
  imageUrl: string;
}

/** voice_configs: parameter settings of a synthetic voice, including speed and effects. */
export interface VoiceConfig {
  dims: number[]; // LATENT_DIMS latent voice-space coordinates
  speed: number;
  effect: Effect;
}

/** Which parameter a matching iteration adjusts. */
export type MatchDimension = { kind: 'latent'; index: number } | { kind: 'speed' } | { kind: 'effect' };

/** slider_choices: one participant's chosen value for the parameter being adjusted. */
export interface SliderChoice {
  participant: string;
  value: number | Effect;
  at: number;
}

export interface MatchIterationRecord {
  iteration: number;
  dimension: MatchDimension;
  sentence: string;
  choices: SliderChoice[];
  before: VoiceConfig;
  after: VoiceConfig | null;
}

/** Process-1 chain state for one robot. */
export interface MatchChain {
  robotId: string;
  config: VoiceConfig; // current version of voice_configs for this robot
  history: MatchIterationRecord[]; // every round kept (versions of voice_configs)
  iteration: number; // index of the iteration currently collecting choices
  done: boolean;
  finalVoiceUrl?: string; // voices_1 for this robot once done
}

export interface MatchOption {
  value: number | Effect;
  audioUrl: string | null;
}

export interface MatchTrial {
  robot: Robot;
  iteration: number;
  totalIterations: number;
  dimension: MatchDimension;
  sentence: string;
  current: number | Effect;
  options: MatchOption[];
  ready: boolean;
  error?: string;
  responses: number;
  responsesNeeded: number;
}

/** image_tags / voice_tags item. */
export interface Tag {
  id: string;
  text: string;
  author: string;
  ratings: number[]; // 1..5 from image_tag_feedback / voice_tag_feedback
  flags: number;
  removed: boolean;
}

/** image_tag_feedback / voice_tag_feedback entry. */
export interface TagFeedback {
  tagId: string;
  rating: number | null;
  flag: boolean;
}

export type TagModality = 'image' | 'voice';

export interface TagChain {
  itemId: string; // robot id (image) or robot id whose voice is labelled (voice)
  modality: TagModality;
  tags: Tag[];
  participants: string[];
  done: boolean;
}

/** image_ratings_raw / voice_ratings_raw row. */
export interface RawRating {
  participant: string;
  itemId: string;
  attribute: string;
  value: number; // 1..5
  at: number;
}

/** image_ratings / voice_ratings: aggregated attribute ratings per item. */
export interface RatingTable {
  items: string[];
  attributes: string[];
  means: (number | null)[][]; // items × attributes
  counts: number[][];
}

/** perceptual_factors */
export interface PerceptualFactors {
  attributes: string[];
  names: string[]; // short names from top-loading attributes
  loadings: number[][]; // attributes × factors
  variance: number[]; // proportion of variance per factor
  robotScores: Record<string, number[]>; // robot id → factor scores
  scoreRange: [number, number][]; // per factor min/max across robots
  createdAt: number;
}

/** visual_voice_candidates / profile_voice_candidates with their similarities. */
export interface Candidate {
  robot: Robot;
  config: VoiceConfig;
  voiceUrl: string | null;
  similarity: number; // visual_similarities / profile_similarities, 0..1
}

export interface Settings {
  responsesPerIteration: number;
  iterations: number;
  tagParticipantsTarget: number;
  attributesTarget: number;
  attributesPerRater: number;
  factors: number;
}

export const DEFAULT_SETTINGS: Settings = {
  responsesPerIteration: 5,
  iterations: 16,
  tagParticipantsTarget: 10,
  attributesTarget: 40,
  attributesPerRater: 5,
  factors: 7,
};

export function dimensionLabel(d: MatchDimension): string {
  if (d.kind === 'latent') return `Voice dimension ${d.index + 1}`;
  if (d.kind === 'speed') return 'Speaking speed';
  return 'Audio effect';
}
