import type { WeightedKeyword } from './lib/prompt';

/** r8: one round in the version history (composed by tool_1 compose / appended by tool_1 expand). */
export interface HistoryRecord {
  id: string;
  version: number;
  parentId?: string;
  origin: 'generate' | 'regenerate' | 'reweight' | 'region-edit';
  createdAt: number;
  rawPrompt?: string; // r1, for the first round
  prompt: string; // r2 (plain text)
  keywords: WeightedKeyword[]; // r2 split into keywords, with r34 weights where set
  svg: string; // r3 (or r24 / r35 / r3_2)
  seed: number; // r4
  attention: number[][]; // r5*: one GRID×GRID map per keyword, flattened row-major
  alignment: number; // r6
  heatmaps: string[]; // r7: one heat-map image (data URL) per keyword
  attentionStale?: boolean; // true after a region edit: maps were computed for the parent image
  note?: string; // e.g. the region-edit instruction (r41)
}

/** r10 row / r11 item. */
export interface ModifierRow {
  modifier: string;
  category: string;
  frequency: number;
}

/** r9 record as returned by search (r19 image + r20 prompt). */
export interface PromptRecord {
  id: string;
  prompt: string;
  svg?: string;
}

export interface Match {
  term: string;
  score: number;
}

/** r40 */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}
