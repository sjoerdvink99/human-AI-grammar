// Representations of the design, named after their identifiers.

/** r1: artifact tabular — the dataset. */
export interface Dataset {
  name: string;
  columns: string[];
  rows: Row[];
}
export interface Row {
  id: number;
  values: Record<string, string>;
}

/** r2: instruction graph — pipeline from source columns to outputs. */
export interface PipelineNode {
  id: string;
  kind: "column" | "output";
  /** for column nodes */
  column?: string;
  /** for output nodes: "text" = document text that is embedded and searched, "meta" = columns shown in tables */
  output?: "text" | "meta";
  label: string;
}
export interface PipelineGraph {
  format: "system-x-pipeline";
  version: 1;
  nodes: PipelineNode[];
  edges: { from: string; to: string }[];
  /** separator used when several columns flow into the text node */
  separator: string;
}

/** r3: instruction record — embedding config (model_1). */
export interface EmbedConfig {
  model: string;
  axes: string[];
  batchSize: number;
}

/** an element of a language* collection (r9, r15, r24, r28, r36, r42) */
export interface Doc {
  rowId: number;
  text: string;
}
/** r9 item + r10 score */
export interface ScoredDoc extends Doc {
  score: number;
}

/** r6: instruction record — search config. */
export interface SearchConfig {
  topK: number;
  minScore: number;
}

/** r18: instruction record — theme config. */
export interface ThemeConfig {
  k: number;
  maxWords: number;
  model: string;
}

/** r19..r22 (or r29..r32): result of the theme pipeline. */
export interface Themes {
  docs: Doc[];
  extractions: string[];
  vectors: number[][];
  assignments: number[];
  names: string[];
}

/** r39: artifact graph — theme graph. */
export interface ThemeGraph {
  nodes: { id: string; level: 1 | 2; cluster: number; label: string; rowIds: number[] }[];
  edges: { from: string; to: string; rowIds: number[] }[];
}
