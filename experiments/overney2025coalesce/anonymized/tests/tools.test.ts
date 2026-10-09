import { describe, expect, it } from "vitest";
import { composePrompt, translateThemeMap } from "../shared/tools.ts";
import { extractJson } from "../server/model.ts";
import { replaceSpan } from "../client/src/state.ts";
import { emptyBrief, type Doc } from "../shared/types.ts";

const doc: Doc = { title: "T", paragraphs: [{ id: "p1", text: "Hello brave world." }, { id: "p2", text: "Second." }] };

describe("tool_1 compose", () => {
  it("includes filled brief fields and the request", () => {
    const p = composePrompt({ ...emptyBrief, topic: "Cats", tone: "warm" }, "Keep it short");
    expect(p).toContain("Topic: Cats");
    expect(p).toContain("Tone: warm");
    expect(p).not.toContain("Audience");
    expect(p).toContain("Keep it short");
  });
});

describe("tool_2 translate", () => {
  it("drops assignments for unknown labels/paragraphs and computes coverage", () => {
    const m = translateThemeMap(doc, [{ id: "l1", name: "A" }], [
      { paragraphId: "p1", labelId: "l1", strength: 1 },
      { paragraphId: "p9", labelId: "l1", strength: 1 },
      { paragraphId: "p2", labelId: "l2", strength: 1 },
    ]);
    expect(m.cells).toHaveLength(1);
    expect(m.cols[0].coverage).toBe(0.5);
    expect(m.rows).toHaveLength(2);
  });
});

describe("model output parsing", () => {
  it("extracts JSON from fenced or noisy text", () => {
    expect(extractJson('```json\n["a"]\n```')).toEqual(["a"]);
    expect(extractJson('Sure: {"x": 1} done')).toEqual({ x: 1 });
  });
});

describe("span replacement", () => {
  it("replaces the selected span and falls back to text search", () => {
    expect(replaceSpan(doc, "p1", 6, 11, "brave", "big").paragraphs[0].text).toBe("Hello big world.");
    expect(replaceSpan(doc, "p1", 0, 5, "brave", "big").paragraphs[0].text).toBe("Hello big world.");
  });
});
