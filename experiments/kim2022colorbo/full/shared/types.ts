import type { VocabColor } from './color';

/** training_palettes: one row of the tabular palette collection. */
export interface Palette { name: string; colors: string[]; }

/** color_embedding: a learned vector per vocabulary colour; harmonious colours lie close. */
export interface ColorEmbedding {
  vocab: VocabColor[];
  vectors: number[][]; // unit-normalised, same order as vocab
  dims: number;
  trainedAt: string;
  trainingPaletteCount: number;
  /** mean cosine similarity of colour pairs that co-occur in a training palette vs random pairs */
  quality: { coOccurringSimilarity: number; randomSimilarity: number };
}

/** used_colors item sent to the model. */
export interface UsedColorDTO { hex: string; area: number; }

/** suggested_colors item: a colour that goes well with the used colours. */
export interface SuggestedColor {
  hex: string;
  vocabId: string;
  /** mean cosine similarity in the embedding to the used colours (−1..1) */
  harmony: number;
  reason: string;
}

export interface MatchRequest { usedColors: UsedColorDTO[]; segmentsToFill: number; }
export interface MatchResponse { suggestedColors: SuggestedColor[]; }
