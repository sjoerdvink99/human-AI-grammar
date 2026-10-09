// Processes 3–9 on the server: planning, action translation, and the functions an approved action executes.
import { callModel } from "../model.ts";
import { embed } from "../embed.ts";
import { listVideos, getVideo } from "../library.ts";
import { match } from "./vectorStore.ts";
import {
  BRAINSTORMING_PREAMBLE, OVERVIEW_PREAMBLE, PLANNING_PREAMBLE, STORYBOARDING_PREAMBLE, TRANSLATE_PREAMBLE,
  composeBrainstormingPrompt, composeOverviewPrompt, composePlanningPrompt, composeStoryboardingPrompt, composeTranslatePrompt,
} from "../prompts.ts";
import {
  FUNCTION_NAMES, type ChatMessage, type FunctionCall, type Plan, type RankedVideo, type StoryboardResult, type TimelineClip,
} from "../../shared/types.ts";
import { validateFunctionCall, validateStoryboardOrder } from "../validate.ts";

// ---------- Process 3: planning (loop via plan_revision) ----------
export async function generatePlan(args: {
  history: ChatMessage[];
  command?: string;
  previousPlan?: Plan;
  revision?: string;
}): Promise<Plan> {
  const prompt = composePlanningPrompt(args); // tool_1 compose → planning_prompt_1
  const out = await callModel<{ goal: string; actions: string[] }>({
    role: "model_2",
    system: PLANNING_PREAMBLE,
    prompt,
    schema: {
      type: "object",
      properties: { goal: { type: "string" }, actions: { type: "array", items: { type: "string" } } },
      required: ["goal", "actions"],
    },
  });
  return {
    goal: String(out.goal ?? "").trim(),
    actions: (out.actions ?? []).filter((a) => typeof a === "string" && a.trim()).map((text) => ({ text: text.trim(), status: "pending" })),
  };
}

// ---------- Process 4: model_3 translate approved next_action → function_call ----------
export async function translateAction(history: ChatMessage[], plan: Plan, nextAction: string): Promise<FunctionCall> {
  const out = await callModel<unknown>({
    role: "model_3",
    system: TRANSLATE_PREAMBLE,
    prompt: composeTranslatePrompt(history, plan, nextAction),
    schema: {
      type: "object",
      properties: {
        name: { type: "string", enum: [...FUNCTION_NAMES] },
        arguments: {
          type: "object",
          properties: { query: { type: "string" }, topic: { type: "string" }, instructions: { type: "string" } },
        },
      },
      required: ["name", "arguments"],
    },
  });
  return validateFunctionCall(out);
}

function allNarrations() {
  return listVideos().filter((v) => v.narration).map((v) => ({ videoId: v.videoId, narration: v.narration }));
}

// ---------- Process 5 ----------
export async function generateOverview(call: FunctionCall): Promise<string> {
  const out = await callModel<{ overview: string }>({
    role: "model_2",
    system: OVERVIEW_PREAMBLE,
    prompt: composeOverviewPrompt(call, allNarrations()),
    schema: { type: "object", properties: { overview: { type: "string" } }, required: ["overview"] },
  });
  return out.overview.trim();
}

// ---------- Process 6 ----------
export async function brainstormIdeas(call: FunctionCall): Promise<string[]> {
  const out = await callModel<{ ideas: string[] }>({
    role: "model_2",
    system: BRAINSTORMING_PREAMBLE,
    prompt: composeBrainstormingPrompt(call, allNarrations()),
    schema: { type: "object", properties: { ideas: { type: "array", items: { type: "string" } } }, required: ["ideas"] },
  });
  return (out.ideas ?? []).filter((i) => typeof i === "string" && i.trim());
}

// ---------- Process 7: extract query → model_4 translate → tool_2 match ----------
export async function retrieveVideos(call: FunctionCall): Promise<{ query: string; ranked: RankedVideo[] }> {
  const query = (call.arguments.query ?? "").trim(); // tool_1 extract → retrieval_query_1
  if (!query) throw new Error("retrieve_videos needs a query");
  const queryEmbedding = await embed(query); // model_4 translate
  return { query, ranked: match(queryEmbedding) }; // tool_2 match → ranked_videos_1
}

// ---------- Process 9: storyboard the timeline ----------
export async function storyboard(call: FunctionCall, timeline: TimelineClip[]): Promise<StoryboardResult> {
  if (timeline.length === 0) throw new Error("The timeline is empty: add clips from the gallery first.");
  // tool_1 extract → timeline_narrations_1 + timeline_video_ids_1
  const ids = [...new Set(timeline.map((c) => c.videoId))];
  const narrations = ids.map((id) => ({ videoId: id, narration: getVideo(id)?.narration }));
  const out = await callModel<{ storyboard: string; order: number[] }>({
    role: "model_2",
    system: STORYBOARDING_PREAMBLE,
    prompt: composeStoryboardingPrompt(call, timeline, narrations),
    schema: {
      type: "object",
      properties: { storyboard: { type: "string" }, order: { type: "array", items: { type: "integer" } } },
      required: ["storyboard", "order"],
    },
  });
  // tool_1 extract → storyboard_1 + storyboard_video_order_1 (validated)
  return { storyboard: String(out.storyboard ?? "").trim(), order: validateStoryboardOrder(out.order, ids) };
}

/** tool_1 execute: dispatch a function_call. Results are applied to gallery/timeline by the client (tool_1 modify). */
export async function executeFunctionCall(call: FunctionCall, timeline: TimelineClip[]) {
  switch (call.name) {
    case "footage_overview":
      return { name: call.name, overview: await generateOverview(call) };
    case "brainstorm_ideas":
      return { name: call.name, ideas: await brainstormIdeas(call) };
    case "retrieve_videos":
      return { name: call.name, ...(await retrieveVideos(call)) };
    case "storyboard":
      return { name: call.name, ...(await storyboard(call, timeline)) };
  }
}
