import type { CrossAttention } from "./crossAttention";

export type MaskDab = { x: number; y: number; r: number };

export type VersionKind = "generate" | "regenerate" | "attention" | "inpaint";

/** version_records: one entry per generated or refined image (tool_1 compose / expand). */
export interface VersionRecord {
  id: string;
  index: number;
  parentId: string | null;
  kind: VersionKind;
  createdAt: string;
  prompt: string;
  initialPrompt?: string;
  tokens: string[];
  svg: string;
  crossAttention: CrossAttention | null;
  /** attention_maps: per token, GRID×GRID row-major values in [0,1] (null for inpaint versions) */
  attentionMaps: number[][] | null;
  /** token_saliency: per token, sums to 1 */
  tokenSaliency: number[] | null;
  attentionFactors?: Record<number, number>;
  inpaintingPrompt?: string;
  inpaintingMask?: MaskDab[];
}

export interface DbEntry {
  id: string;
  prompt: string;
}

export interface ModifierFrequency {
  phrase: string;
  n: number;
  count: number;
}

export const GRID = 32;
export const IMAGE_SIZE = 512;
