// Representations of the design, named after their identifiers (see PLAN.md).

/** r1 — instruction language: the user's prompt. */
export type Prompt = string;

export const STYLES = ["flat", "line art", "geometric", "painterly"] as const;
export type Style = (typeof STYLES)[number];

/** r2 — instruction record: generation configuration. */
export interface GenerationConfig {
  imageCount: number; // how many variants / images to generate (4–24)
  modifiersPerVariant: number; // modifier phrases borrowed from each retrieved row (1–4)
  style: Style; // categorical rendering style
  seed: number;
}

export const DEFAULT_CONFIG: GenerationConfig = {
  imageCount: 12,
  modifiersPerVariant: 3,
  style: "flat",
  seed: 1,
};

/** r3 — artifact tabular: one row of the prompt database. */
export interface PromptRow {
  id: string;
  prompt: string; // "subject, modifier, modifier, …"
  detail: number; // 1–5 hyper-parameter: level of detail
  palette: string; // hyper-parameter: colour palette name
}

/** r4 — instruction record: one generation request (variant prompt + hyper-parameters). */
export interface GenerationRequest {
  id: string;
  prompt: string;
  modifiers: string[];
  sourceRowId: string;
  sourcePrompt: string;
  similarity: number; // retrieval score of the source row
  detail: number;
  palette: string;
  style: Style;
  seed: number;
}

/** r5 — artifact visual: one generated image (SVG markup). */
export interface GeneratedImage {
  id: string;
  requestId: string;
  svg: string;
}

/** Vectors produced by model_2 (r6, r7, r9, r10, r27). */
export type Vector = number[];

/** r8 — artifact record: image + request + relevance to the user prompt. */
export interface ImageRecord {
  imageId: string;
  request: GenerationRequest;
  relevance: number; // 0–1
}

/** r12 — artifact spatial: 2D layout, coordinates normalised to 0–1. */
export interface LayoutPoint {
  imageId: string;
  x: number;
  y: number;
}

/** r13 — artifact graph: hierarchical cluster tree. */
export interface ClusterNode {
  id: string;
  imageIds: string[];
  height: number; // linkage distance (0 for leaves)
  children: ClusterNode[];
}

/** r15 — evaluation numeric: keyword score for a cluster. */
export interface KeywordScore {
  nodeId: string;
  keyword: string;
  score: number;
}

/** r16 — artifact language: label of one cluster. */
export interface ClusterLabel {
  nodeId: string;
  label: string;
  keywords: string[];
}

/** r17 — artifact graph: cluster tree with labels attached. */
export interface LabelledNode extends ClusterNode {
  label: string;
  children: LabelledNode[];
}

/** Everything process 1 produces up to the image map (r18). */
export interface PipelineResult {
  round: number;
  prompt: Prompt; // r1
  config: GenerationConfig; // r2
  requests: GenerationRequest[]; // r4*
  images: GeneratedImage[]; // r5*
  promptVector: Vector; // r6
  imageVectors: Record<string, Vector>; // r7*
  records: ImageRecord[]; // r8*
  imageEmbeddings: Record<string, Vector>; // r9*
  promptEmbeddings: Record<string, Vector>; // r10*
  layout: LayoutPoint[]; // r12
  tree: ClusterNode; // r13
  keywords: string[]; // r14*
  keywordScores: KeywordScore[]; // r15*
  labels: ClusterLabel[]; // r16*
  labelledTree: LabelledNode; // r17
}

export type RunStatus = "selecting" | "generating" | "embedding" | "analysing" | "done" | "error";

export interface RunState {
  id: string;
  round: number;
  prompt: string;
  status: RunStatus;
  message: string;
  requests: GenerationRequest[];
  images: GeneratedImage[];
  failed: string[]; // request ids whose generation failed validation
  result?: PipelineResult;
  error?: string;
}

/** r19 / r31 / r34 — selection records referring to images. */
export type ImageSelection = string[];

/** Selection summary composed for r20–r23. */
export interface SelectionSummary {
  imageIds: string[]; // r19 (columns of r20)
  keywords: { keyword: string; count: number; inSelection: number; overall: number; lift: number }[]; // r21 + r23 data
  table: { imageId: string; prompt: string; detail: number; palette: string; style: string; relevance: number }[]; // r22
  matrix: { keyword: string; imageId: string }[]; // r20 cells
}

/** r36 — artifact record: details of one image. */
export interface ImageDetail {
  imageId: string;
  svg: string;
  request: GenerationRequest;
  relevance: number;
  clusterLabel: string;
  topAxes: { axis: string; value: number }[];
}
