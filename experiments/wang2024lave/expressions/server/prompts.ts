// Preambles (…_preamble_1) and tool_1 compose functions that build prompts only from the
// representations in the state preceding each model step.
import type { ChatMessage, FunctionCall, Plan, TimelineClip, VisualNarration } from "../shared/types.ts";

export const CAPTION_PREAMBLE = `You caption frames sampled from a user's video footage for a video editing assistant.
For each image file you are given, open it with the Read tool and write one concrete sentence describing what is visible:
subjects, actions, setting, camera framing. Do not speculate beyond what is visible.`;

export const NARRATION_PREAMBLE = `You write visual narrations of video clips for a video editing assistant.
Given time-stamped frame captions of one clip, write a short title (max 8 words) and a 2-3 sentence summary
of what happens in the clip, in chronological order. Only use information present in the captions.`;

export const PLANNING_PREAMBLE = `You are a video editing agent that helps a user create a video from their own footage.
You can perform exactly these actions, each of which the user approves before it runs:
- footage_overview: summarise all footage in the library.
- brainstorm_ideas: propose ideas for videos that could be made from the footage (optionally around a topic).
- retrieve_videos: search the footage library with a language query and rank clips by relevance in the gallery.
- storyboard: reorder the clips currently in the timeline into a narrative and write a storyboard.
The user does these themselves in the interface, so never plan them as actions: adding clips from the gallery to the timeline,
removing clips, trimming a clip (they select a clip and describe the trim), reordering by hand, undo and preview.
Given the conversation and the user's latest command (or a revision of your previous plan), state the editing goal in one sentence
and give an ordered list of short actions, each naming one of the four actions above with its specifics.
If the command needs a user-side step, mention it in the goal and keep the action list to what you can do (it may be empty).`;

export const TRANSLATE_PREAMBLE = `You translate one approved step of a video editing plan into a function call.
Available functions:
- footage_overview() — no arguments.
- brainstorm_ideas(topic?: string)
- retrieve_videos(query: string) — query is a short description of the visual content to find.
- storyboard(instructions?: string) — narrative instructions for ordering the timeline clips.
Use the conversation for context (e.g. what the user wants). Return exactly one call.`;

export const OVERVIEW_PREAMBLE = `You are a video editing assistant. Given visual narrations of every clip in the user's footage library
(each with its video ID), write a concise overview (one paragraph plus a few bullet themes) of what the footage contains,
mentioning video IDs in brackets like [3] where useful. Write plain text without markdown formatting.`;

export const BRAINSTORMING_PREAMBLE = `You are a creative video editing assistant. Given visual narrations of the user's footage
(each with its video ID), propose distinct ideas for videos the user could make from this footage. Each idea is one or two sentences
naming the concept and which video IDs (in brackets like [2]) it would use. Only use footage that exists. Plain text, no markdown.`;

export const STORYBOARDING_PREAMBLE = `You are a video editing assistant that storyboards the clips in a user's timeline.
Given the narrations of the timeline clips (with video IDs) and optional instructions, decide a narrative order for exactly these clips
and write a storyboard: a short paragraph per scene in that order, citing video IDs in brackets like [4]. Plain text, no markdown.
The order must contain every given video ID exactly once and no other IDs.`;

export const TRIMMING_PREAMBLE = `You are a video editing assistant that trims a single clip.
You get time-stamped captions of frames sampled from the clip and a trimming command from the user.
Return the start and end time in seconds of the segment that satisfies the command, within the clip's duration,
and a one or two sentence rationale referring to the frame captions. Frames are samples: a segment may extend
to halfway between sampled frames.`;

// ---------- compose functions ----------

export function composeCaptionPrompt(frames: { time: number; path: string }[]): string {
  return `Caption these ${frames.length} frames, in order. Return one caption per frame with its index.\n` +
    frames.map((f, i) => `${i}: t=${f.time.toFixed(1)}s file=${f.path}`).join("\n");
}

export function composeNarrationPrompt(filename: string, duration: number, captions: { time: number; caption: string }[]): string {
  return `Clip "${filename}" (${duration.toFixed(1)} s). Frame captions:\n` +
    captions.map((c) => `[${c.time.toFixed(1)}s] ${c.caption}`).join("\n");
}

function historyText(history: ChatMessage[], max = 20): string {
  return history.slice(-max).map((m) => `${m.role.toUpperCase()}: ${m.text}`).join("\n") || "(empty)";
}

/** planning_prompt_1 from editing_command (first round) or previous plan + plan_revision (later rounds). */
export function composePlanningPrompt(args: {
  history: ChatMessage[];
  command?: string;
  previousPlan?: Plan;
  revision?: string;
}): string {
  if (args.previousPlan && args.revision !== undefined) {
    return `Conversation so far:\n${historyText(args.history)}\n\nYour previous plan:\nGoal: ${args.previousPlan.goal}\n` +
      args.previousPlan.actions.map((a, i) => `${i + 1}. ${a.text}`).join("\n") +
      `\n\nThe user asks to revise it: "${args.revision}"\nReturn the revised goal and action list.`;
  }
  return `Conversation so far:\n${historyText(args.history)}\n\nUser's editing command: "${args.command}"`;
}

export function composeTranslatePrompt(history: ChatMessage[], plan: Plan, nextAction: string): string {
  return `Conversation so far:\n${historyText(history)}\n\nEditing goal: ${plan.goal}\nApproved action to translate: "${nextAction}"`;
}

function narrationLines(narrations: { videoId: number; narration?: VisualNarration }[]): string {
  return narrations
    .filter((n) => n.narration)
    .map((n) => `[${n.videoId}] ${n.narration!.title}: ${n.narration!.summary}`)
    .join("\n");
}

export function composeOverviewPrompt(call: FunctionCall, narrations: { videoId: number; narration?: VisualNarration }[]): string {
  return `Footage narrations:\n${narrationLines(narrations)}\n\nRequest: ${JSON.stringify(call)}`;
}

export function composeBrainstormingPrompt(call: FunctionCall, narrations: { videoId: number; narration?: VisualNarration }[]): string {
  const topic = call.arguments.topic ? `Topic: ${call.arguments.topic}\n` : "";
  return `${topic}Footage narrations:\n${narrationLines(narrations)}\n\nPropose 3 to 5 ideas.`;
}

export function composeStoryboardingPrompt(
  call: FunctionCall,
  timeline: TimelineClip[],
  narrations: { videoId: number; narration?: VisualNarration }[],
): string {
  const instr = call.arguments.instructions ? `Instructions: ${call.arguments.instructions}\n` : "";
  return `${instr}Timeline clips (current order):\n${narrationLines(narrations)}\n\nVideo IDs to order: ${timeline.map((c) => c.videoId).join(", ")}`;
}

export function composeTrimmingPrompt(
  duration: number,
  captions: { time: number; caption?: string }[],
  command: string,
): string {
  return `Clip duration: ${duration.toFixed(1)} s\nFrame captions:\n` +
    captions.map((c) => `[${c.time.toFixed(1)}s] ${c.caption ?? "(no caption)"}`).join("\n") +
    `\n\nTrimming command: "${command}"`;
}
