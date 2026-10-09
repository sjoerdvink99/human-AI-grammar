import type {
  ActivityContext,
  ActivityOption,
  AgreedOption,
  Counterproposal,
  FinalDecision,
  FollowupQuestion,
  IntakeQuestion,
  PreferredOption,
} from "../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  intakeQuestion: (advisor_prompt: string) => post<IntakeQuestion>("/api/intake-question", { advisor_prompt }),
  followupQuestion: (activity_context: ActivityContext) => post<FollowupQuestion>("/api/followup-question", { activity_context }),
  activitySummary: (activity_context: ActivityContext) => post<{ summary: string }>("/api/activity-summary", { activity_context }),
  activityOptions: (activity_summary: string) => post<{ options: ActivityOption[] }>("/api/activity-options", { activity_summary }),
  counterproposal: (preferred_option: PreferredOption, preference_reason: string) =>
    post<Counterproposal>("/api/counterproposal", { preferred_option, preference_reason }),
  modifyCounterproposal: (counterproposal: Counterproposal, negotiation_response: string) =>
    post<Counterproposal>("/api/counterproposal/modify", { counterproposal, negotiation_response }),
  finalDecision: (agreed_option: AgreedOption) => post<FinalDecision>("/api/final-decision", { agreed_option }),
};
