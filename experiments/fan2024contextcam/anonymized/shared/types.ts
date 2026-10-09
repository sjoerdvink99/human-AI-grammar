// Typed representations from design.json. Names follow the design identifiers (r1 … r38).

/** r2 / r2_2 / r34 — artifact record: candidate terms extracted deterministically by tool_1. */
export interface TermRecord {
  source: string;
  terms: { term: string; count: number; firstIndex: number }[];
}

/** r3 (relevance) and r4 (concreteness) — label numeric, one value in [0,1] per term of r2. */
export interface TermScores {
  relevance: Record<string, number>; // r3
  concreteness: Record<string, number>; // r4
}

/** r5 / r6 / r5_2 / r35 — selection record referring into a TermRecord. */
export interface TermSelection {
  terms: string[];
  rationale: string;
}

/** r18 / r28 — selection categorical: the fixed set of edit types. */
export const EDIT_TYPES = ["add", "remove", "recolor", "restyle", "reposition", "replace"] as const;
export type EditType = (typeof EDIT_TYPES)[number];

/** r12 + r13 — instruction language pair produced by model_4 translate. */
export interface ImagePrompts {
  imagePrompt: string; // r12
  negativePrompt: string; // r13
}

/** r32 — artifact record: profile extracted by model_5 from a source document (r31). */
export interface Profile {
  name: string;
  summary: string;
  audience: string;
  values: string[];
  tone: string;
  keywords: string[];
  palette: string[];
}

/** A visual artifact (r14, r22, r30). Always SVG markup. */
export interface VisualArtifact {
  svg: string;
  /** Optional raster data URL for an uploaded base layer (r22). */
  baseImage?: string;
}
