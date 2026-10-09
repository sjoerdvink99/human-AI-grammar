/**
 * One function per [model op] in design.json. Each builds its prompt ONLY from the
 * representations in the state preceding the step, and validates the output with zod.
 * Invalid outputs are retried once, then reported.
 */
import { z } from "zod";
import { callModel } from "./llm.ts";
import {
  ActivityContext,
  ActivityOptions,
  ActivitySummary,
  AgreedOption,
  Counterproposal,
  FinalDecision,
  FollowupQuestion,
  IntakeQuestion,
  PreferredOption,
} from "../shared/types.ts";

async function run<T extends z.ZodTypeAny>(schema: T, system: string, prompt: string): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const retryNote = attempt ? `\n\nYour previous output was invalid (${lastError}). Follow the schema exactly.` : "";
    const raw = await callModel({ system, prompt: prompt + retryNote, schema: jsonSchema });
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    lastError = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  }
  throw new Error(`Model output failed validation: ${lastError}`);
}

const transcript = (ctx: ActivityContext) =>
  ctx.entries.map((e, i) => `Q${i + 1} (${e.kind}): ${e.question}\nA${i + 1}: ${e.answer}`).join("\n\n");

/** 1. (advisor_prompt_1) -> [model generate]~ -> (intake_question_1) */
export function generateIntakeQuestion(advisorPrompt: string) {
  return run(
    IntakeQuestion,
    `${advisorPrompt}\n\nYou are starting a conversation. Write ONE warm, open intake question (max 2 sentences) that asks what activity the person wants help deciding on and a bit about their situation.`,
    "Write the intake question now.",
  );
}

/** 3. (activity_context_1) -> [model generate]~ -> (activity_context_1) + (followup_question_1) */
export function generateFollowupQuestion(context: ActivityContext) {
  return run(
    FollowupQuestion,
    `You are an interviewer gathering context to recommend an activity. Read the interview so far. If you already know the person's goal, main constraints (time, budget, energy, location, company) and preferences well enough to propose good options, set "sufficient" to true and "question" to "". Otherwise set "sufficient" to false and ask ONE short follow-up question about the most important missing information. Never repeat a question already asked.`,
    `Interview so far:\n\n${transcript(context)}`,
  );
}

/** 5. (activity_context_1) -> [model compose]~ -> (activity_summary_1) */
export function composeActivitySummary(context: ActivityContext) {
  return run(
    ActivitySummary,
    `Compose a concise summary (3-6 sentences, second person) of the person's activity goal, constraints and preferences based only on the interview. Do not invent facts.`,
    `Interview:\n\n${transcript(context)}`,
  );
}

/** 6. (activity_summary_1) -> [model generate]~ -> (activity_options_1)* */
export function generateActivityOptions(summary: string) {
  return run(
    ActivityOptions,
    `Generate 3 to 5 distinct, concrete activity options that fit the summary. Each has a short title and a description (2-4 sentences) saying what it involves and why it fits. Make the options meaningfully different from each other.`,
    `Summary:\n${summary}`,
  );
}

/** 9. (preferred_option_1) + (preference_reason_1) -> [model generate]~ -> (counterproposal_1) */
export function generateCounterproposal(preferred: PreferredOption, reason: string) {
  return run(
    Counterproposal,
    `You are an advisor negotiating with a person about an activity. They told you which option they prefer and why. Make a counterproposal: an adjusted or alternative version that keeps what they value (their reason) but improves on a weakness of their choice (e.g. feasibility, sustainability, balance, cost, safety). Be concrete. "proposal" states the counterproposal; "justification" explains in 1-3 sentences why, referring to their reason.`,
    `Preferred option: ${preferred.title}\n${preferred.description}\n\nTheir reason: ${reason}`,
  );
}

/** 11. (counterproposal_1) + (negotiation_response_1) -> [model modify]~ -> (counterproposal_1) */
export function modifyCounterproposal(current: Counterproposal, response: string) {
  return run(
    Counterproposal,
    `You are an advisor in a negotiation. Revise your current counterproposal in light of the person's response. Move toward their position where their objection is reasonable, hold your ground (politely) where it is not. Keep it concrete. "proposal" is the revised counterproposal; "justification" explains what you changed and why (1-3 sentences).`,
    `Current counterproposal: ${current.proposal}\nYour justification: ${current.justification}\n\nPerson's response: ${response}`,
  );
}

/** 13. (agreed_option_1) -> [model compose]~ -> (final_decision_1) */
export function composeFinalDecision(agreed: AgreedOption) {
  return run(
    FinalDecision,
    `Compose the final decision for an activity that a person and their advisor agreed on. "decision" is one sentence stating what they will do. "plan" is a short paragraph on how/when/where. "first_step" is a single concrete action they can take today.`,
    `Agreed option: ${agreed.text}`,
  );
}

export const RequestBodies = {
  intakeQuestion: z.object({ advisor_prompt: z.string().trim().min(10).max(4000) }),
  followupQuestion: z.object({ activity_context: ActivityContext }),
  activitySummary: z.object({ activity_context: ActivityContext }),
  activityOptions: z.object({ activity_summary: z.string().trim().min(1).max(4000) }),
  counterproposal: z.object({ preferred_option: PreferredOption, preference_reason: z.string().trim().min(3).max(2000) }),
  modifyCounterproposal: z.object({ counterproposal: Counterproposal, negotiation_response: z.string().trim().min(1).max(2000) }),
  finalDecision: z.object({ agreed_option: AgreedOption }),
};
