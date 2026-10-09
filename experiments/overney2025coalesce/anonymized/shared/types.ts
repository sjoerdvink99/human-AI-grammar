// Representations of the design, named after their identifiers (r1..r27).
import { z } from "zod";

/** r1 — instruction record: the writing brief. */
export const BriefSchema = z.object({
  topic: z.string(),
  genre: z.string(),
  audience: z.string(),
  tone: z.string(),
  length: z.string(),
  keyPoints: z.string(),
});
export type Brief = z.infer<typeof BriefSchema>;
export const BRIEF_FIELDS = ["topic", "genre", "audience", "tone", "length", "keyPoints"] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];
export const emptyBrief: Brief = { topic: "", genre: "", audience: "", tone: "", length: "", keyPoints: "" };

/** r2 — artifact language*: suggestions for the brief (each a text item, optionally tied to a field). */
export const BriefSuggestionSchema = z.object({
  field: z.enum(BRIEF_FIELDS),
  text: z.string().min(1),
});
export type BriefSuggestion = z.infer<typeof BriefSuggestionSchema>;

/** r5 — artifact record: the document. */
export const ParagraphSchema = z.object({ id: z.string(), text: z.string() });
export const DocSchema = z.object({
  title: z.string(),
  paragraphs: z.array(ParagraphSchema).min(1),
});
export type Paragraph = z.infer<typeof ParagraphSchema>;
export type Doc = z.infer<typeof DocSchema>;

/** r6, r9, r13 — selection record: a span inside one paragraph of r5. */
export const SelectionSchema = z.object({
  paragraphId: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
});
export type Selection = z.infer<typeof SelectionSchema>;

/** r14 — evaluation record: rubric scores 1–5. */
export const SCORE_KEYS = ["clarity", "coherence", "concision", "engagement"] as const;
export const ScoresSchema = z.object({
  clarity: z.number().min(1).max(5),
  coherence: z.number().min(1).max(5),
  concision: z.number().min(1).max(5),
  engagement: z.number().min(1).max(5),
});
export type Scores = z.infer<typeof ScoresSchema>;

/** r17, r23 — artifact record*: a proposed paragraph revision. */
export const RevisionSchema = z.object({
  paragraphId: z.string(),
  text: z.string().min(1),
  rationale: z.string(),
});
export type Revision = z.infer<typeof RevisionSchema>;

/** r19 — label language*: theme labels. */
export type Label = { id: string; name: string };

/** r20 — label record*: assignment of a label to a paragraph. */
export const AssignmentSchema = z.object({
  paragraphId: z.string(),
  labelId: z.string(),
  strength: z.number().min(0).max(1),
});
export type Assignment = z.infer<typeof AssignmentSchema>;

/** r21 — artifact visual: theme map data (rendered as SVG on the client). */
export type ThemeMap = {
  rows: { paragraphId: string; index: number; preview: string }[];
  cols: { labelId: string; name: string; coverage: number }[];
  cells: { paragraphId: string; labelId: string; strength: number }[];
};

/** r26 — evaluation record*: per-paragraph evaluation against a label. */
export const LabelEvaluationSchema = z.object({
  paragraphId: z.string(),
  score: z.number().min(1).max(5),
  comment: z.string(),
  suggestion: z.string(),
});
export type LabelEvaluation = z.infer<typeof LabelEvaluationSchema>;
