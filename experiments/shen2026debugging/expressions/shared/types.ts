// Representations of the System X design. Names follow the design identifiers without versions.

/** images_1: artifact visual (collection) — screenshots supplied with the question. */
export interface ImageInput {
  name: string;
  /** data URL (image/png, image/jpeg, image/webp, image/gif) */
  dataUrl: string;
}

/** documents_*: artifact language (collection) — matched documentation passages. */
export interface Doc {
  id: string;
  title: string;
  section: string;
  text: string;
  url: string;
  score: number;
  /** the plan step that matched it */
  plan: string;
}

/** summaries_*: artifact language (collection). */
export interface Summary {
  docId: string;
  title: string;
  summary: string;
}

/** candidate_specs_* / revised_specs_*: artifact formal (collection). */
export interface Candidate {
  id: string;
  /** Vega-Lite JSON text */
  spec: string;
  rationale: string;
}

/** compiler_feedback_1: artifact record. */
export interface CompilerFeedback {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** tool_2 execute output: a view (artifact visual) plus compiler feedback. */
export interface ExecResult extends CompilerFeedback {
  svg: string | null;
}

/** annotation_*: instruction spatial — marks drawn on a view, in view pixel coordinates. */
export interface Annotation {
  kind: 'rect' | 'path' | 'point';
  points: { x: number; y: number }[];
  label?: string;
}

/** One round of revision inside historical_context. */
export interface HistoryRound {
  round: number;
  spec: string;
  feedbackIntent: string;
}

/** historical_context_1: instruction record. */
export interface HistoricalContext {
  question: string;
  intent: string;
  rounds: HistoryRound[];
}

/** Input to process 2 or process 4: either intent_1 or historical_context_1. */
export type RepairContext =
  | { kind: 'intent'; intent: string }
  | { kind: 'history'; history: HistoricalContext };
