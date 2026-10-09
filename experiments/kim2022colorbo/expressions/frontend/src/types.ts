// Representations of the design, named after their identifiers (without version).

/** (request_1: instruction categorical) */
export const REQUEST_MODES = ["harmonious", "contrasting", "calm", "vivid"] as const;
export type Request = (typeof REQUEST_MODES)[number];

export type CaptureSource = "paper" | "camera";

/** (training_palettes_1: artifact tabular) — one row */
export interface TrainingPalette {
  name: string;
  colors: string[];
}

/** (color_embedding_1: artifact numeric) — 2-D view of the learned token vectors */
export interface ColorEmbedding {
  n_palettes: number;
  dim: number;
  tokens: { token: number; hex: string; count: number; x: number; y: number }[];
}

/** (pieces_1: artifact spatial)* */
export interface Piece {
  id: number;
  area: number;
  centroid: [number, number];
  radius: number;
  angle: number;
  color: string | null;
  colored: boolean;
}

/** (used_colors_1: artifact numeric)* */
export interface UsedColor {
  hex: string;
  pieces: number;
}

/** (segments_1: artifact spatial)* */
export interface Segment {
  id: number;
  piece_ids: number[];
  radius: number;
  ring: number;
  count: number;
  area: number;
  color: string | null;
  colored: boolean;
}

/** (suggested_colors_1: artifact numeric)* */
export interface SuggestedColor {
  hex: string;
  matches: string | null;
  reason: string;
}

/** (ai_palettes_1: artifact numeric)* */
export interface AiPalette {
  index: number;
  score: number;
  assignment: Record<string, string>;
  colors: string[];
}

/** (completed_mandalas_1: artifact visual)* */
export interface CompletedMandala {
  palette: AiPalette;
  image: string;
}

export interface Round {
  id: string;
  request: Request;
  source: CaptureSource;
  capture?: string; // (capture_1: artifact visual)
  processed_image: string; // (processed_image_1: artifact visual)
  pieces: Piece[];
  pieces_image: string;
  used_colors: UsedColor[];
  segments: Segment[];
  segments_image: string;
  suggested_colors?: SuggestedColor[];
  match_source?: string;
  match_note?: string;
  ai_palettes?: AiPalette[];
  completed_mandalas?: CompletedMandala[];
  projected_view?: string; // projected_view_1
}

/** (layer_choice_1: selection record) */
export interface LayerChoice {
  completion_index: number;
  x: number;
  y: number;
}

export interface Layer {
  segment_id: number;
  color: string;
  ring: number;
  image: string;
}

/** What the projector currently shows (projected_view_1 / _2 / _3). */
export interface ProjectedView {
  which: 1 | 2 | 3;
  image: string;
  caption: string;
}
