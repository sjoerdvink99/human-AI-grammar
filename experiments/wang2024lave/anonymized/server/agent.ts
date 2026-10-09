// Process 3 (agent conversation + plan, with plan-revision loop) and
// Process 4 (executing the plan one action at a time).
import { callModelJSON } from "./model.js";
import { AGENT_SYSTEM } from "./prompts.js";
import { save, state } from "./store.js";
import { brainstorm, footageOverview, searchFootage, storyboard } from "./functions.js";
import type { ChatMessage, FunctionCall, PlanStep } from "./types.js";

function historyText(chat: ChatMessage[]) {
  return chat
    .slice(-30)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}${m.ideas ? "\n" + m.ideas.map((s, i) => `  ${i + 1}. ${s}`).join("\n") : ""}`)
    .join("\n");
}

/** P3 tool_1 compose: r9 + r10 + r11 → r12, or (loop) r13 + r14 + r15 → r12 */
export function composeAgentPrompt(message: string, mode: "message" | "feedback"): string {
  const planText = state.plan.map((s, i) => `${i + 1}. [${s.status}] ${s.text}`).join("\n") || "(none)";
  const turn =
    mode === "feedback"
      ? `Your current proposed plan:\n${planText}\n\nThe user gives feedback on this plan: ${message}\nRevise the plan accordingly.`
      : `The user says: ${message}`;
  return `${AGENT_SYSTEM}

Conversation so far:
${historyText(state.chat) || "(empty)"}

${turn}

Reply with JSON only: {"reply": string (a short reply to the user, explaining the plan if any), "plan": [string, ...] (ordered actions, each naming the function it uses; may be empty)}`;
}

/** P3 model_2 generate~: r12 → r13 (reply) + r14 (plan) */
export async function agentRespond(message: string, mode: "message" | "feedback") {
  const r12 = composeAgentPrompt(message, mode);
  state.chat.push({ role: "user", content: mode === "feedback" ? `(plan feedback) ${message}` : message });
  save();
  const out = await callModelJSON(r12, (v) => {
    const o = v as { reply?: unknown; plan?: unknown };
    if (typeof o.reply !== "string" || !o.reply.trim()) throw new Error("reply required");
    if (!Array.isArray(o.plan) || !o.plan.every((s) => typeof s === "string" && s.trim())) throw new Error("plan must be a list of strings");
    return { reply: o.reply.trim(), plan: (o.plan as string[]).slice(0, 6) };
  });
  state.chat.push({ role: "assistant", content: out.reply });
  state.plan = out.plan.map((text): PlanStep => ({ text, status: "pending" }));
  save();
  return out;
}

/** P4 tool_1 extract: r14 → r16 (the next pending action) */
export function nextAction(): { index: number; step: PlanStep } | null {
  const index = state.plan.findIndex((s) => s.status === "pending");
  return index < 0 ? null : { index, step: state.plan[index] };
}

const FNS = ["footage_overview", "brainstorm", "search_footage", "storyboard"] as const;

/** P4 model_3 translate~: r16 (+ r14, r10, r17) → r18 function call */
export async function actionToCall(action: string): Promise<FunctionCall> {
  const prompt = `Translate an action from an assistant's plan into exactly one function call for a video editing tool.
Functions:
- footage_overview {}  — summarize all footage
- brainstorm {"direction"?: string}  — propose video ideas
- search_footage {"query": string}  — semantic search over video descriptions; the query describes the visual content sought
- storyboard {"direction"?: string}  — reorder timeline clips into a narrative

Full plan:
${state.plan.map((s, i) => `${i + 1}. ${s.text}`).join("\n")}

Recent conversation:
${historyText(state.chat.slice(-8))}

Action to translate (approved by the user): ${action}

Reply with JSON only: {"fn": one of ${FNS.map((f) => `"${f}"`).join(", ")}, "args": {...}}`;
  return callModelJSON<FunctionCall>(prompt, (v) => {
    const o = v as { fn?: unknown; args?: Record<string, unknown> };
    const args = o.args && typeof o.args === "object" ? o.args : {};
    const optStr = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : undefined);
    switch (o.fn) {
      case "footage_overview": return { fn: "footage_overview", args: {} };
      case "brainstorm": return { fn: "brainstorm", args: { direction: optStr(args.direction) } };
      case "storyboard": return { fn: "storyboard", args: { direction: optStr(args.direction) } };
      case "search_footage": {
        const query = optStr(args.query);
        if (!query) throw new Error("search_footage needs a non-empty query");
        return { fn: "search_footage", args: { query } };
      }
      default: throw new Error(`unknown function ${String(o.fn)}`);
    }
  }, { model: process.env.MODEL_TRANSLATE });
}

/** P4 tool_1 execute: r18 → r19 */
export async function executeCall(call: FunctionCall): Promise<ChatMessage> {
  switch (call.fn) {
    case "footage_overview": return { role: "tool", call, content: await footageOverview() };
    case "brainstorm": {
      const ideas = await brainstorm(call);
      return { role: "tool", call, content: ideas.length ? "Video ideas:" : "There is no processed footage yet.", ideas };
    }
    case "search_footage": return { role: "tool", call, content: await searchFootage(call) };
    case "storyboard": return { role: "tool", call, content: await storyboard(call) };
  }
}

/** P4 human specify r17 (run | skip) → translate → execute → tool_1 modify r10, then loops to the next action. */
export async function decideStep(decision: "run" | "skip") {
  const next = nextAction();
  if (!next) throw new Error("no pending action");
  if (decision === "skip") {
    next.step.status = "skipped";
    save();
    return;
  }
  try {
    const r18 = await actionToCall(next.step.text);
    const r19 = await executeCall(r18);
    state.chat.push(r19); // tool_1 modify: r10
    next.step.status = "done";
  } catch (e) {
    next.step.status = "error";
    state.chat.push({ role: "tool", content: `Action failed: ${e instanceof Error ? e.message : String(e)}` });
  }
  save();
}
