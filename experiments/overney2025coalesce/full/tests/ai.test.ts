import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectContext, Questionnaire } from "../shared/schemas";

const reply = vi.fn();
vi.mock("../server/llm.js", () => ({ callModel: (o: { schema: { parse: (x: unknown) => unknown } }) => Promise.resolve(o.schema.parse(reply(o))) }));
const AI = await import("../server/ai.js");

const ctx: ProjectContext = { title: "P", guideType: "survey", goals: "g", decisions: "d", community: "c", mode: "online", targetMinutes: 5, logistics: "l" };
const q: Questionnaire = {
  title: "T",
  sections: [
    { id: "s1", title: "A", cells: [
      { id: "c1", kind: "question", text: "q1", timeEstimateSec: 15 },
      { id: "c2", kind: "question", text: "q2", timeEstimateSec: 20 },
      { id: "t1", kind: "text", text: "intro" },
    ] },
  ],
};
beforeEach(() => reply.mockReset());

describe("model step validation", () => {
  it("restricts topic assignments to known topics and existing questions", async () => {
    reply.mockReturnValue({ assignments: [
      { cellId: "c1", topics: ["parks", "Invented"] },
      { cellId: "ghost", topics: ["parks"] },
    ] });
    const out = await AI.assignTopics(q, ["Parks"]);
    expect(out).toEqual([{ cellId: "c1", topics: ["Parks"] }, { cellId: "c2", topics: [] }]);
  });
  it("only suggests deleting questions that are in the topic, and never all of them", async () => {
    reply.mockReturnValue({ suggestions: [
      { cellId: "c1", reason: "r", timeSavedSec: 99 },
      { cellId: "c2", reason: "r", timeSavedSec: 1 },
      { cellId: "zzz", reason: "r", timeSavedSec: 1 },
    ] });
    const ta = [{ cellId: "c1", topics: ["X"] }, { cellId: "c2", topics: ["X"] }];
    const out = await AI.suggestDeletions(ctx, q, ta, "X");
    expect(out).toEqual([{ cellId: "c1", reason: "r", timeSavedSec: 15 }]);
  });
  it("refuses deletion suggestions for a topic with fewer than two questions", async () => {
    await expect(AI.suggestDeletions(ctx, q, [{ cellId: "c1", topics: ["X"] }], "X")).rejects.toThrow(/at least two/);
  });
  it("snaps addition suggestions to an existing section", async () => {
    reply.mockReturnValue({ suggestions: [{ text: "new", format: "open", explanation: "e", timeEstimateSec: 30.4, sectionId: "nope" }] });
    const [s] = await AI.suggestAdditions(ctx, q, [], "X");
    expect(s.sectionId).toBe("s1");
    expect(s.timeEstimateSec).toBe(30);
  });
  it("rejects rewording a text cell and requires exactly three rewordings", async () => {
    await expect(AI.rewordQuestion(ctx, q, { sectionId: "s1", cellId: "t1" })).rejects.toThrow(/not a question/);
    reply.mockReturnValue({ alternatives: ["a", "b"] });
    await expect(AI.rewordQuestion(ctx, q, { sectionId: "s1", cellId: "c1" })).rejects.toThrow();
  });
  it("quality check runs three classifiers and explains only flagged ones", async () => {
    reply.mockImplementation((o?: { step: string }) => {
      if (!o) return undefined;
      if (o.step === "rationales") return { explanations: [{ dimension: "bias", explanation: "friendly" }] };
      return { flagged: o.step.endsWith("bias"), rationale: "tech" };
    });
    const r = await AI.checkQuality(q, { sectionId: "s1", cellId: "c1" });
    expect(r.quality_checks).toEqual({ readability: { flagged: false }, bias: { flagged: true }, specificity: { flagged: false } });
    expect(r.raw_rationales).toEqual([{ dimension: "bias", text: "tech" }]);
    expect(r.rationales).toEqual([{ dimension: "bias", text: "friendly" }]);
  });
  it("assigns ids to a generated draft", async () => {
    reply.mockReturnValue({ title: "D", sections: [{ title: "S", cells: [{ kind: "question", text: "x", format: "open" }] }] });
    const d = await AI.generateQuestionnaire(ctx);
    expect(d.sections[0].id).toMatch(/^s_/);
    expect(d.sections[0].cells[0]).toMatchObject({ kind: "question", text: "x", timeEstimateSec: 30 });
  });
});
