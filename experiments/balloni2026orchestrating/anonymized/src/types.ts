// Shared types. Names follow the design's identifiers (r1 … r19) — see PLAN.md / README.md.

/** r3: one item of the generated image collection. `svg` is the current version (r3_1 or r3_2). */
export interface ImageItem {
  id: string;
  index: number;
  svg: string;
  /** Earlier versions, oldest first (kept so edits can be compared and reverted). */
  versions: string[];
}

/** r5: one question graph per requirement. Nodes are yes/no questions, `parent` is the dependency edge. */
export interface QuestionNode {
  id: string;
  question: string;
  parent: string | null;
}
export interface QuestionGraph {
  requirement: string;
  nodes: QuestionNode[];
}

/** r6: categorical answer per image × question. */
export type Answer = "yes" | "no";
export type AnswerMatrix = Record<string, Record<string, Answer>>; // imageId -> questionId -> answer

/** r12 / r15: rectangular region, in image (or composite) pixel coordinates. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r13: edit options record. */
export interface EditOptions {
  scope: "regions" | "whole";
  strength: "subtle" | "moderate" | "strong";
  preserveStyle: boolean;
}

/** r19: spatial layout. Coordinates normalized 0–1. */
export interface LayoutObject {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  images: { imageId: string; objects: LayoutObject[] }[];
}

export type Stage =
  | "idle"
  | "generating" // P1.1
  | "extracting" // P1.2
  | "decomposing" // P1.3
  | "answering" // P1.4
  | "scoring" // P1.5 + P1.6
  | "revising" // P1.7
  | "ready" // process 2 start state
  | "editing" // P2.3–P2.6
  | "review" // P2.7
  | "reviewed" // after P2.7, before P2.8
  | "error";

export interface PendingEdit {
  imageIds: string[];
  before: Record<string, string>; // r3_1 svgs of edited items
  after: Record<string, string>; // r3_2 svgs
  compositePng: string; // r14 + r15 overlay, data URL (shown for transparency)
  instruction: string; // r11
}

export interface Session {
  id: string;
  stage: Stage;
  log: { t: number; msg: string }[];
  error?: string;
  referenceImage: string; // r1 data URL
  prompt: string; // r2
  images: ImageItem[]; // r3
  requirements: string[]; // r4
  questionGraphs: QuestionGraph[]; // r5
  answers: AnswerMatrix; // r6
  scores: Record<string, number>; // r7
  feedback: Record<string, string>; // r8
  suggestedPrompts: Record<string, string>; // r9
  pendingEdit?: PendingEdit;
  verdict?: "accept" | "reject"; // r18
  layout?: Layout; // r19
  layoutBusy?: boolean;
  layoutError?: string;
}
