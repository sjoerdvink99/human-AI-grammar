/**
 * Representations of the design (design.json), named after their identifier without version.
 * Shared by client and server. Zod schemas validate every model output and request body.
 */
import { z } from "zod";

const text = (min = 1, max = 4000) => z.string().trim().min(min).max(max);

/** (advisor_prompt_1: instruction language) */
export const AdvisorPrompt = text(10, 4000);
export type AdvisorPrompt = z.infer<typeof AdvisorPrompt>;

/** (intake_question_1: instruction language) */
export const IntakeQuestion = z.object({ question: text(5, 600) });
export type IntakeQuestion = z.infer<typeof IntakeQuestion>;

/** (activity_context_1: artifact language) — interview transcript, Q→A entries */
export const ContextEntry = z.object({
  kind: z.enum(["intake", "followup"]),
  question: text(1, 600),
  answer: text(1, 4000),
});
export const ActivityContext = z.object({ entries: z.array(ContextEntry).min(1).max(20) });
export type ContextEntry = z.infer<typeof ContextEntry>;
export type ActivityContext = z.infer<typeof ActivityContext>;

/** (followup_question_1: instruction language) — plus a sufficiency flag that drives the loop check */
export const FollowupQuestion = z.object({
  sufficient: z.boolean(),
  question: z.string().trim().max(600),
});
export type FollowupQuestion = z.infer<typeof FollowupQuestion>;

/** (activity_summary_1: artifact language) */
export const ActivitySummary = z.object({ summary: text(20, 2000) });
export type ActivitySummary = z.infer<typeof ActivitySummary>;

/** (activity_options_1: artifact language)* */
export const ActivityOption = z.object({
  title: text(2, 120),
  description: text(10, 1200),
});
export const ActivityOptions = z.object({ options: z.array(ActivityOption).min(3).max(5) });
export type ActivityOption = z.infer<typeof ActivityOption> & { id: string };

/** (preferred_option_1: selection language) — a reference into activity_options */
export const PreferredOption = z.object({ id: z.string(), title: text(), description: text() });
export type PreferredOption = z.infer<typeof PreferredOption>;

/** (preference_reason_1: artifact language) */
export const PreferenceReason = text(3, 2000);

/** (counterproposal_1: artifact language) */
export const Counterproposal = z.object({
  proposal: text(10, 1500),
  justification: text(10, 1500),
});
export type Counterproposal = z.infer<typeof Counterproposal>;

/** (negotiation_response_1: artifact language) */
export const NegotiationResponse = text(1, 2000);

/** (agreed_option_1: selection language) — points at a counterproposal round or the user's own preference */
export const AgreedOption = z.object({
  source: z.enum(["counterproposal", "preferred_option"]),
  round: z.number().int().min(1).optional(),
  text: text(1, 3000),
});
export type AgreedOption = z.infer<typeof AgreedOption>;

/** (final_decision_1: artifact language) */
export const FinalDecision = z.object({
  decision: text(10, 600),
  plan: text(10, 2000),
  first_step: text(3, 400),
});
export type FinalDecision = z.infer<typeof FinalDecision>;

export const DEFAULT_ADVISOR_PROMPT = `You are a friendly, practical activity advisor. You help a person decide on one concrete activity to do — for example a way to exercise, a hobby to pick up, or how to spend a free weekend. Ask about their goals, constraints (time, budget, energy, location) and preferences, then propose options. You may push back when an option does not fit what they told you, but respect their final say.`;
