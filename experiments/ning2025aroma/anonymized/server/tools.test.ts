import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePlaybackCommand } from "../client/src/tool5.ts";
import { composeAnswerPrompt, composeIndex, parseSubtitles } from "./tools/tool1.ts";
import { matchContext, matchHistory } from "./tools/tool6.ts";
import type { Session } from "./types.ts";

const srt = `1
00:00:01,000 --> 00:00:03,000
Crack two eggs.

2
00:00:12,000 --> 00:00:14,500
Whisk until <i>smooth</i>.`;

test("parseSubtitles reads SRT cues", () => {
  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[1], { start: 12, end: 14.5, text: "Whisk until smooth." });
});

const r7 = composeIndex({
  videoId: "v",
  title: "Omelette",
  duration: 30,
  r2: "title: Omelette\n[1.0-3.0] Crack two eggs.\n[12.0-14.5] Whisk until smooth.",
  r5: [
    { t: 0, caption: "Two eggs next to a bowl" },
    { t: 10, caption: "A whisk in a bowl of egg" },
    { t: 20, caption: "Egg mixture in a hot pan" },
  ],
  r6: [
    { start: 0.5, end: 3, text: "First crack two eggs into a bowl." },
    { start: 11, end: 15, text: "Then whisk them until smooth." },
    { start: 21, end: 28, text: "Pour into a buttered pan." },
  ],
});

test("composeIndex builds one segment per keyframe with speech and subtitles", () => {
  assert.equal(r7.segments.length, 3);
  assert.equal(r7.segments[0].speech, "First crack two eggs into a bowl.");
  assert.equal(r7.segments[1].subtitles, "Whisk until smooth.");
  assert.equal(r7.segments[2].end, 30);
  assert.equal(r7.containerText, "title: Omelette");
});

const session: Session = {
  id: "s",
  videoId: "v",
  createdAt: "",
  version: 3,
  currentSegment: 1,
  progress: [
    {
      at: "2026-01-01T10:00:00Z",
      snapshotUrl: "",
      sceneDescription: "A bowl with whisked eggs",
      evaluation: { segmentIndex: 1, status: "in_progress", matches: "eggs whisked", issues: [], suggestion: "heat the pan" },
      feedback: "Good, now heat the pan.",
    },
  ],
  dialogue: [{ id: "d", at: "2026-01-01T10:01:00Z", kind: "question", question: "how much butter", versions: [{ at: "", text: "A small knob of butter." }] }],
};

test("matchContext retrieves by keyword and by position for next_step", () => {
  const byWord = matchContext("what goes in the pan?", "video_content", r7, session, null);
  assert.equal(byWord.segments[0].index, 2);
  const next = matchContext("what now", "next_step", r7, session, null);
  assert.deepEqual(next.segments.map((s) => s.index), [2]);
  assert.ok(next.latestScene);
  const prompt = composeAnswerPrompt("what now", "next_step", next);
  assert.match(prompt, /Segment 2/);
});

test("matchHistory finds session-log entries", () => {
  const m = matchHistory("how much butter did you say", session);
  assert.ok(m.entries.some((e) => e.text.includes("knob of butter")));
});

test("parsePlaybackCommand maps phrases to actions", () => {
  assert.equal(parsePlaybackCommand("play that again"), "replay");
  assert.equal(parsePlaybackCommand("slow down please"), "slower");
  assert.equal(parsePlaybackCommand("pause"), "pause");
  assert.equal(parsePlaybackCommand("hello"), null);
});
