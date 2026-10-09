// Types named after the design's identifiers (without version suffix).

export const CATEGORIES = ["hat", "top", "bottom", "shoes", "accessory"] as const;
export type Category = (typeof CATEGORIES)[number];

export const STYLE_AXES = ["cute", "cool", "elegant", "sporty", "fantasy", "ornate", "bright", "warm"] as const;
export const SOCIAL_AXES = ["hub", "bridge", "gifter", "receiver", "team", "chat", "loyalty", "reach"] as const;

export const POOLS = ["style", "social", "popular", "explore"] as const;
export type PoolName = (typeof POOLS)[number];
export const POOL_LABELS: Record<PoolName, string> = {
  style: "Style-similar",
  social: "Friends' items",
  popular: "Popular",
  explore: "Explore",
};

/** game_logs: one row per logged event */
export interface GameLog {
  ts: number;
  player_id: string;
  event: "purchase" | "try_on" | "team_up" | "chat" | "gift";
  target_id: string; // attire id for purchase/try_on, player id otherwise
}

/** attire_images: one item of the gallery */
export interface Attire {
  id: string;
  name: string;
  category: Category;
  price: number;
  svg: string;
}

/** social_graphs: ego network of one player */
export interface SocialGraph {
  player_id: string;
  nodes: string[];
  links: { source: string; target: string; weight: number; kinds: string[] }[];
}

/** preference_features: one row per player */
export interface PreferenceFeatures {
  player_id: string;
  name: string;
  level: number;
  activity: number;
  spend: number;
  purchases: number;
  try_ons: number;
  friends: number;
  category_share: Record<Category, number>;
  owned: string[];
  tried: string[];
}

/** player_preferences: composed table row */
export interface PlayerPreference extends PreferenceFeatures {
  social: number[]; // social_embeddings, SOCIAL_AXES
  taste: number[]; // mean avatar_embeddings of owned/tried attire, STYLE_AXES
}

/** preference_projections: one 2D view */
export interface Projection {
  name: string;
  points: { player_id: string; x: number; y: number }[];
}

/** ratio_settings */
export interface RatioSettings {
  weights: Record<PoolName, number>;
  pool_size: number;
  k: number;
}

export interface CandidateRow {
  attire_id: string;
  pool: PoolName;
  base: number; // pool-specific relevance used for ranking within the pool
}

export interface ScoredRow extends CandidateRow {
  score: number;
  reason: string;
}

/** sd_metrics: similarity / diversity metrics of a recommendation list */
export interface SdMetrics {
  similarity: number;
  diversity: number;
  novelty: number;
  social_share: number;
  pool_mix: Record<PoolName, number>;
}

/** One complete round of the tuning loop (P2 / P3 second half) */
export interface TuningRound {
  round: number;
  player_id: string;
  ratio_settings: RatioSettings;
  candidate_pools: Record<PoolName, CandidateRow[]>;
  sampled_pools: Record<PoolName, CandidateRow[]>;
  fused_candidates: CandidateRow[];
  candidate_scores: ScoredRow[];
  recommendations: ScoredRow[];
  sd_metrics: SdMetrics;
}

export interface ReferenceRatio {
  player_id: string;
  ratio_settings: RatioSettings;
  sd_metrics: SdMetrics;
}

export interface PropagatedRatio {
  player_id: string;
  weights: Record<PoolName, number>;
  nearest_reference: string;
  confidence: number; // propagation_confidences
  rationale: string;
}

export interface GroupRecommendation {
  player_id: string;
  is_reference: boolean;
  weights: Record<PoolName, number>;
  recommendations: string[];
  sd_metrics: SdMetrics;
}

export interface UncertainPlayer {
  player_id: string;
  reason: string;
}

export interface GroupMetrics {
  members: number;
  references: number;
  mean_similarity: number;
  mean_diversity: number;
  mean_novelty: number;
  mean_confidence: number;
  catalogue_coverage: number;
  uncertain: number;
}

export interface GroupRun {
  propagated_ratios: PropagatedRatio[];
  group_recommendations: GroupRecommendation[];
  uncertain_players: UncertainPlayer[];
  group_metrics: GroupMetrics;
}

export interface Dataset {
  game_logs: GameLog[];
  attire_images: Attire[];
}

export interface PipelineResult {
  social_graphs: SocialGraph[];
  preference_features: PreferenceFeatures[];
  social_embeddings: Record<string, number[]>;
  avatar_embeddings: Record<string, number[]>;
  player_preferences: PlayerPreference[];
  preference_projections: Projection[];
}
