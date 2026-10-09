// Functions the agent can call (P5, P6, P7, P9) and the trim step (P11).
import { callModel, callModelJSON } from "./model.js";
import { embed } from "./embed.js";
import { match } from "./vectorIndex.js";
import { BRAINSTORM, OVERVIEW, STORYBOARD, TRIM } from "./prompts.js";
import { save, state, updateTimeline } from "./store.js";
import type { FunctionCall, Video } from "./types.js";

const ready = () => state.videos.filter((v) => v.status === "ready");
const describe = (v: Video) => `[${v.id}] ${v.title} (${v.duration.toFixed(1)}s): ${v.summary}`;

/** P5: r18 + r4* + r20 → compose r21 → model_2 generate~ → r22 */
export async function footageOverview(): Promise<string> {
  const vids = ready();
  if (!vids.length) return "There is no processed footage yet.";
  const r21 = `${OVERVIEW}\n\nFootage:\n${vids.map(describe).join("\n")}`;
  return (await callModel(r21)).trim();
}

/** P6: r18 + r4* + r23 → compose r24 → model_2 generate~ → r25* */
export async function brainstorm(call: Extract<FunctionCall, { fn: "brainstorm" }>): Promise<string[]> {
  const vids = ready();
  if (!vids.length) return [];
  const r24 = `${BRAINSTORM}${call.args.direction ? `\nDirection from the user: ${call.args.direction}` : ""}

Footage:
${vids.map(describe).join("\n")}

Reply with JSON only: {"ideas": [string, ...]} with 3 to 5 ideas.`;
  return callModelJSON(r24, (v) => {
    const ideas = (v as { ideas?: unknown }).ideas;
    if (!Array.isArray(ideas) || !ideas.length || !ideas.every((s) => typeof s === "string" && s.trim()))
      throw new Error("ideas must be a non-empty list of strings");
    return (ideas as string[]).slice(0, 5);
  });
}

/** P7: r18 → extract r26 → model_4 translate r27 → tool_2 match r28* → tool_1 modify r6_2 */
export async function searchFootage(call: Extract<FunctionCall, { fn: "search_footage" }>): Promise<string> {
  const r26 = call.args.query.trim(); // tool_1 extract
  const r27 = await embed(r26); // model_4 translate
  const r28 = match(state.index, r27); // tool_2 match
  // tool_1 modify: gallery shows results first, then everything else
  const ranked = r28.map((m) => m.id);
  state.gallery.order = [...ranked, ...state.gallery.order.filter((id) => !ranked.includes(id))];
  state.gallery.query = r26;
  state.gallery.results = r28;
  save();
  const top = r28.slice(0, 3).map((m) => {
    const v = state.videos.find((x) => x.id === m.id);
    return `[${m.id}] ${v?.title ?? "?"} (score ${m.score})`;
  });
  return top.length ? `Searched footage for "${r26}". The gallery is now sorted by relevance. Top matches: ${top.join("; ")}.` : "No indexed footage to search.";
}

/** P9: r18 + r29_2 + r4* + r5* + r31 → extract → compose r34 → model_2 generate~ r35 → extract r36, r37* → modify r29_3 */
export async function storyboard(call: Extract<FunctionCall, { fn: "storyboard" }>): Promise<string> {
  const clips = state.timeline.clips;
  if (clips.length < 2) return "Add at least two clips to the timeline before storyboarding.";
  // tool_1 extract: r32* (descriptions) and r33* (numbers) of the clips on the timeline
  const lines = clips.map((c, i) => {
    const v = state.videos.find((x) => x.id === c.videoId);
    return `clip ${i}: video [${c.videoId}] ${v?.title ?? ""} — ${v?.summary ?? ""} (uses ${c.start.toFixed(1)}–${c.end.toFixed(1)}s)`;
  });
  // tool_1 compose: r34
  const r34 = `${STORYBOARD}${call.args.direction ? `\nDirection from the user: ${call.args.direction}` : ""}

Clips on the timeline (by index):
${lines.join("\n")}

Reply with JSON only: {"narrative": string (2-4 sentences describing the story), "order": [clip indices in the new order]}`;
  const n = clips.length;
  // model_2 generate~ → r35, validated: order must be a permutation of 0..n-1
  const r35 = await callModelJSON(r34, (v) => {
    const o = v as { narrative?: unknown; order?: unknown };
    if (typeof o.narrative !== "string" || !o.narrative.trim()) throw new Error("narrative required");
    if (!Array.isArray(o.order) || o.order.length !== n) throw new Error(`order must list all ${n} clip indices`);
    const seen = new Set(o.order);
    if (seen.size !== n || !o.order.every((i) => Number.isInteger(i) && i >= 0 && i < n)) throw new Error("order must be a permutation");
    return { narrative: o.narrative.trim(), order: o.order as number[] };
  });
  // tool_1 extract r36, r37 → tool_1 modify r29_3
  const snapshot = clips.map((c) => c.clipId);
  updateTimeline((t) => {
    if (t.clips.map((c) => c.clipId).join() !== snapshot.join()) throw new Error("timeline changed during storyboarding; try again");
    return { ...t, clips: r35.order.map((i) => t.clips[i]), narrative: r35.narrative };
  });
  return `Reordered the timeline: ${r35.narrative}`;
}

/** P11: r39 selected clip → extract r40*, r41* → + r42 → compose r43 → model_2 extract~ r44 → extract r45, r46 → modify r29_5 */
export async function trimClip(clipId: number, request: string) {
  const clip = state.timeline.clips.find((c) => c.clipId === clipId);
  if (!clip) throw new Error("clip not found");
  const video = state.videos.find((v) => v.id === clip.videoId);
  if (!video) throw new Error("video not found");
  const r41 = video.frames.map((f) => `- t=${f.time}s: ${f.caption}`).join("\n");
  const r43 = `${TRIM}

Video [${video.id}] "${video.title}", duration ${video.duration.toFixed(2)}s. Summary: ${video.summary}
Keyframes:
${r41}

User request: ${request}

Reply with JSON only: {"start": number, "end": number, "reasoning": string (1-2 sentences explaining the choice)}`;
  const r44 = await callModelJSON(r43, (v) => {
    const o = v as { start?: unknown; end?: unknown; reasoning?: unknown };
    if (typeof o.start !== "number" || typeof o.end !== "number") throw new Error("start and end must be numbers");
    if (typeof o.reasoning !== "string") throw new Error("reasoning required");
    const start = Math.max(0, Math.min(o.start, video.duration));
    const end = Math.max(0, Math.min(o.end, video.duration));
    if (end - start < 0.2) throw new Error("segment must be at least 0.2s and end after start");
    return { start, end, reasoning: o.reasoning.trim() };
  });
  // tool_1 extract r45 (range) + r46 (reasoning) → tool_1 modify r29_5
  updateTimeline((t) => ({
    ...t,
    clips: t.clips.map((c) => (c.clipId === clipId ? { ...c, start: round(r44.start), end: round(r44.end), trimReason: r44.reasoning } : c)),
  }));
  return r44;
}

export const round = (x: number) => Math.round(x * 100) / 100;
