/** Session state (all representations of the process) and pure helpers for the two loops. */
import type {
  ActivityOption,
  AgreedOption,
  ContextEntry,
  Counterproposal,
  FinalDecision,
  PreferredOption,
} from "../shared/types.ts";
import { DEFAULT_ADVISOR_PROMPT } from "../shared/types.ts";

export const MAX_FOLLOWUPS = 3;

/** One negotiation round: a counterproposal version and (if given) the human's response to it. */
export interface Round {
  counterproposal: Counterproposal;
  negotiation_response?: string;
}

export interface Session {
  advisor_prompt: string;
  intake_question?: string;
  activity_context: ContextEntry[];
  followup_question?: string; // open follow-up awaiting an answer
  followups_done: boolean;
  activity_summary?: string;
  activity_options?: ActivityOption[];
  preferred_option?: PreferredOption;
  preference_reason?: string;
  rounds: Round[]; // counterproposal versions, oldest first
  agreed_option?: AgreedOption;
  final_decision?: FinalDecision;
}

export const emptySession = (advisor_prompt = DEFAULT_ADVISOR_PROMPT): Session => ({
  advisor_prompt,
  activity_context: [],
  followups_done: false,
  rounds: [],
});

/** Loop check for (activity_context) -> [model generate] -> followup: stop when the model is satisfied or the cap is hit. */
export function followupLoopDone(sufficient: boolean, followupsAsked: number, max = MAX_FOLLOWUPS): boolean {
  return sufficient || followupsAsked >= max;
}

export const followupCount = (s: Session) => s.activity_context.filter((e) => e.kind === "followup").length;

/** Build agreed_option from a selection on a counterproposal round or the user's own preferred option. */
export function agreedFrom(s: Session, choice: { round: number } | "preferred"): AgreedOption {
  if (choice === "preferred") {
    const p = s.preferred_option!;
    return { source: "preferred_option", text: `${p.title}: ${p.description}` };
  }
  const r = s.rounds[choice.round - 1];
  return { source: "counterproposal", round: choice.round, text: r.counterproposal.proposal };
}

export type StepStatus = "done" | "active" | "todo";

/** The 13 transformations of the design, for the progress rail. */
export const STEPS = [
  "[model generate] intake question",
  "[human specify] answer intake",
  "[model generate] follow-up question",
  "[human specify] answer follow-up",
  "[model compose] activity summary",
  "[model generate] activity options",
  "[human select] preferred option",
  "[human specify] preference reason",
  "[model generate] counterproposal",
  "[human specify] negotiation response",
  "[model modify] counterproposal",
  "[human select] agreed option",
  "[model compose] final decision",
] as const;

/** Index of the step currently in progress (0-based), or STEPS.length when finished. */
export function currentStep(s: Session): number {
  if (s.final_decision) return 13;
  if (s.agreed_option) return 12;
  if (s.rounds.length) {
    const last = s.rounds[s.rounds.length - 1];
    return last.negotiation_response ? 10 : 9;
  }
  if (s.preference_reason) return 8;
  if (s.preferred_option) return 7;
  if (s.activity_options) return 6;
  if (s.activity_summary) return 5;
  if (s.followups_done) return 4;
  if (s.followup_question) return 3;
  if (s.activity_context.length) return 2;
  if (s.intake_question) return 1;
  return 0;
}
