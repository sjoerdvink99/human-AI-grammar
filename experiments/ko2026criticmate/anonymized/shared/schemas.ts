// Typed representations from design.json. Names follow the design identifiers (r1…r14).
import { z } from "zod";

const id = z.string().min(1);

/** r3 — instruction record*: guidelines the descriptions must follow */
export const Guideline = z.object({ id, title: z.string().min(1), text: z.string() });
/** r4 — artifact record*: visual elements extracted from the image */
export const Element = z.object({ id, name: z.string().min(1), kind: z.string(), details: z.string() });
/** r5 — artifact record*: facts read from the image */
export const Fact = z.object({ id, statement: z.string().min(1), element_ids: z.array(z.string()) });
/** r6 — artifact record*: insights generated from the facts */
export const Insight = z.object({
  id,
  insight: z.string().min(1),
  fact_ids: z.array(z.string()),
  importance: z.enum(["high", "medium", "low"]),
});
/** r7 — artifact record*: description drafts composed from insights */
export const Draft = z.object({ id, title: z.string().min(1), text: z.string().min(1), insight_ids: z.array(z.string()) });
/** r9 — instruction record*: evaluation criteria (scored 1–5) */
export const Criterion = z.object({
  id,
  name: z.string().min(1),
  description: z.string(),
  guideline_ids: z.array(z.string()),
});
const score = z.number().int().min(1).max(5);
/** r11 — evaluation record*: per draft × criterion scores */
export const Score = z.object({ draft_id: id, criterion_id: id, score, rationale: z.string() });
/** r12 — evaluation record*: grounding check of claims in drafts */
export const GroundingCheck = z.object({
  draft_id: id,
  claim: z.string().min(1),
  verdict: z.enum(["supported", "unsupported", "uncertain"]),
  note: z.string(),
});
/** r13 — artifact record*: revised drafts */
export const Revision = z.object({
  id,
  source_draft_id: id,
  title: z.string().min(1),
  text: z.string().min(1),
  changes: z.string(),
});
/** r14 — evaluation record*: final scorecard over revisions */
export const FinalScore = z.object({
  draft_id: id,
  draft_title: z.string(),
  criterion_id: id,
  score,
  rationale: z.string(),
});

export type Guideline = z.infer<typeof Guideline>;
export type Element = z.infer<typeof Element>;
export type Fact = z.infer<typeof Fact>;
export type Insight = z.infer<typeof Insight>;
export type Draft = z.infer<typeof Draft>;
export type Criterion = z.infer<typeof Criterion>;
export type Score = z.infer<typeof Score>;
export type GroundingCheck = z.infer<typeof GroundingCheck>;
export type Revision = z.infer<typeof Revision>;
export type FinalScore = z.infer<typeof FinalScore>;

/** Wrap a collection schema as `{ items: [...] }` (structured output needs an object root). */
export const itemsOf = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item) });

/** The full session state held by the client. */
export interface Session {
  imageId: string | null; // r1
  imageUrl: string | null;
  task: string; // r2
  guidelines: Guideline[]; // r3
  elements: Element[]; // r4
  facts: Fact[]; // r5
  insights: Insight[]; // r6
  drafts: Draft[]; // r7
  evalGoal: string; // r8
  criteria: Criterion[]; // r9
  criteriaHistory: { criteria: Criterion[]; feedback: string | null }[]; // r9 rounds of the loop
  criteriaFeedback: string; // r10
  scores: Score[]; // r11
  groundingChecks: GroundingCheck[]; // r12
  revisions: Revision[]; // r13
  finalReport: FinalScore[]; // r14
  stage: number;
}
