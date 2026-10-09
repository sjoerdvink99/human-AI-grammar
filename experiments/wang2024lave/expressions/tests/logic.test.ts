import { describe, expect, it } from "vitest";
import { validateFunctionCall, validateStoryboardOrder, validateTrim } from "../server/validate.ts";
import { addToTimeline, applyStoryboardOrder, commit, current, emptyHistory, moveClip, removeClips, setTrim, undo } from "../src/state/timeline.ts";
import { applyRanking, composeGallery, markInTimeline } from "../src/state/gallery.ts";
import { frameTimes } from "../src/lib/frames.ts";
import { extractNextAction } from "../src/App.tsx";
import { cosine, hashedEmbedding } from "../server/embed.ts";
import { composePlanningPrompt } from "../server/prompts.ts";
import type { Video } from "../shared/types.ts";

const vid = (id: number, duration = 10): Video => ({ videoId: id, filename: `${id}.mp4`, url: "", duration, frames: [], status: "ready" });

describe("validation of generative outputs", () => {
  it("rejects unknown functions and requires a query for retrieval", () => {
    expect(() => validateFunctionCall({ name: "delete_all", arguments: {} })).toThrow();
    expect(() => validateFunctionCall({ name: "retrieve_videos", arguments: {} })).toThrow();
    expect(validateFunctionCall({ name: "retrieve_videos", arguments: { query: " dogs ", bogus: 1 } })).toEqual({
      name: "retrieve_videos",
      arguments: { query: "dogs" },
    });
  });
  it("forces storyboard order to be a permutation of the timeline ids", () => {
    expect(validateStoryboardOrder([3, 3, 9, 1], [1, 2, 3])).toEqual([3, 1, 2]);
  });
  it("clamps and checks trim bounds", () => {
    expect(validateTrim({ start: -2, end: 4, rationale: "x" }, 10)).toEqual({ start: 0, end: 4, rationale: "x" });
    expect(() => validateTrim({ start: 5, end: 3 }, 10)).toThrow();
  });
});

describe("timeline", () => {
  it("adds, reorders, trims, removes and undoes", () => {
    let h = emptyHistory();
    h = commit(h, addToTimeline(current(h), [vid(1), vid(2), vid(3)]));
    expect(current(h).clips.map((c) => c.videoId)).toEqual([1, 2, 3]);
    h = commit(h, applyStoryboardOrder(current(h), [3, 1, 2]));
    expect(current(h).clips.map((c) => c.videoId)).toEqual([3, 1, 2]);
    h = commit(h, moveClip(current(h), 0, 2));
    expect(current(h).clips.map((c) => c.videoId)).toEqual([1, 2, 3]);
    const id = current(h).clips[0].clipId;
    h = commit(h, setTrim(current(h), id, 1, 2));
    expect(current(h).clips[0]).toMatchObject({ start: 1, end: 2 });
    h = commit(h, removeClips(current(h), [id]));
    expect(current(h).clips).toHaveLength(2);
    h = undo(h);
    expect(current(h).clips).toHaveLength(3);
  });
});

describe("gallery", () => {
  it("ranks and marks timeline membership", () => {
    const g = composeGallery([vid(1), vid(2)]);
    const g2 = applyRanking(g, { query: "q", ranked: [{ videoId: 2, score: 0.9 }, { videoId: 1, score: 0.1 }] });
    expect(g2.items.map((i) => i.videoId)).toEqual([2, 1]);
    const g3 = markInTimeline(g2, { clips: [{ clipId: "a", videoId: 1, start: 0, end: 1 }] });
    expect(g3.items.find((i) => i.videoId === 1)?.inTimeline).toBe(true);
  });
});

describe("misc", () => {
  it("samples frames evenly", () => {
    expect(frameTimes(4)).toEqual([1, 3]);
    expect(frameTimes(600)).toHaveLength(12);
  });
  it("extracts the next pending action", () => {
    expect(extractNextAction({ goal: "", actions: [{ text: "a", status: "done" }, { text: "b", status: "pending" }] })).toEqual({ index: 1, text: "b" });
  });
  it("hashed fallback embedding is comparable", () => {
    expect(cosine(hashedEmbedding("dog on beach"), hashedEmbedding("a dog at the beach"))).toBeGreaterThan(
      cosine(hashedEmbedding("dog on beach"), hashedEmbedding("city traffic at night")),
    );
  });
  it("planning prompt includes revision and previous plan", () => {
    const p = composePlanningPrompt({ history: [], previousPlan: { goal: "G", actions: [{ text: "A", status: "pending" }] }, revision: "R" });
    expect(p).toContain("G");
    expect(p).toContain('"R"');
  });
});
