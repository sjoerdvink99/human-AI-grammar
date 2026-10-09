// Types named after the design's representation identifiers (without version suffix).

/** A word token of prompt_1 with its character span. */
export interface Token {
  index: number;
  text: string;
  start: number;
  end: number;
}

/** One weighted elliptical region in normalised image coordinates (0..1). */
export interface AttentionRegion {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  w: number;
}

/** cross_attention: raw per-token attention returned by model_2 generate. */
export interface CrossAttention {
  tokens: Token[];
  regions: AttentionRegion[][]; // regions[tokenIndex]
}

/** attention_maps: one GRID×GRID map per token, each normalised to max 1. */
export type AttentionMap = number[][];

export const GRID = 16;

/** Output of model_2 generate (image + cross_attention). */
export interface Generation {
  svg: string; // image
  crossAttention: CrossAttention;
}

/** Output of tool_3 extract. */
export interface ExtractedAttention {
  attentionMaps: AttentionMap[];
  tokenSaliency: number[];
}

export type VersionKind = "generate" | "regenerate" | "reweight" | "inpaint";

/** version_records: one record per image the user has produced. */
export interface VersionRecord {
  id: string;
  parentId: string | null;
  kind: VersionKind;
  createdAt: number;
  prompt: string;
  svg: string;
  crossAttention: CrossAttention;
  attentionMaps: AttentionMap[];
  tokenSaliency: number[];
  /** attention_factors used for a reweight version. */
  attentionFactors?: Record<number, number>;
  /** inpainting_prompt used for an inpaint version. */
  inpaintingPrompt?: string;
  /** true when attention was carried over from the parent (inpainting does not recompute it). */
  attentionInherited?: boolean;
}

/** diffusion_db_entries: a prompt-gallery entry. */
export interface DbEntry {
  id: string;
  prompt: string;
  seed: number;
}

export interface ModifierFrequency {
  modifier: string;
  count: number;
}

export interface ScoredModifier {
  modifier: string;
  score: number;
}

/** inpainting_mask: MASK_GRID×MASK_GRID booleans, row-major. */
export type InpaintingMask = boolean[][];
export const MASK_GRID = 32;
