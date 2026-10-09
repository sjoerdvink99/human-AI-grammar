import { test } from "node:test";
import assert from "node:assert/strict";
import { generateAnswer, validateAnswer, MAX_ANSWER_WORDS } from "./model.ts";

test("validateAnswer strips markdown and collapses whitespace", () => {
  assert.equal(validateAnswer("**Yes.**\n- The door is open."), "Yes. The door is open.");
});

test("validateAnswer rejects empty output", () => {
  assert.throws(() => validateAnswer("   "));
});

test("validateAnswer caps length", () => {
  const long = Array.from({ length: 200 }, (_, i) => (i % 10 === 9 ? "word." : "word")).join(" ");
  assert.ok(validateAnswer(long).split(" ").length <= MAX_ANSWER_WORDS + 1);
});

test("generateAnswer builds the prompt only from snapshot_2, system_prompt_1, question_1", async () => {
  let seen: any;
  const answer = await generateAnswer(
    { snapshot: { mediaType: "image/jpeg", data: Buffer.from("x") }, systemPrompt: "SYS", question: "Is the light on?" },
    async (req) => { seen = req; return "Yes, the light is on."; },
  );
  assert.equal(answer, "Yes, the light is on.");
  assert.equal(seen.system, "SYS");
  assert.match(seen.user, /Is the light on\?/);
  assert.equal(seen.images.length, 1);
});
