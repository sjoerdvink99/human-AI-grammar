import { describe, expect, it } from "vitest";
import { cleanScores, keepKnown, meanByDraft, missingPairs, uniqueIds } from "../shared/integrity";
import { extractJson } from "../server/llm";
import { Score, itemsOf } from "../shared/schemas";
import { clearFrom, emptySession } from "../src/state";

describe("integrity", () => {
  it("makes ids unique", () => {
    expect(uniqueIds([{ id: "e1" }, { id: "e1" }, { id: "" }], "e").map((x) => x.id)).toEqual(["e1", "e1_2", "e3"]);
  });
  it("drops dangling references", () => {
    expect(keepKnown(["a", "x", "a"], new Set(["a"]))).toEqual(["a"]);
  });
  it("finds missing draft × criterion pairs and cleans scores", () => {
    const s = [
      { draft_id: "d1", criterion_id: "c1", score: 3, rationale: "" },
      { draft_id: "d1", criterion_id: "c1", score: 5, rationale: "dup" },
      { draft_id: "zz", criterion_id: "c1", score: 5, rationale: "" },
    ];
    const clean = cleanScores(s, new Set(["d1", "d2"]), new Set(["c1"]));
    expect(clean).toHaveLength(1);
    expect(missingPairs(clean, [{ id: "d1" }, { id: "d2" }], [{ id: "c1" }])).toEqual(["d2|c1"]);
    expect(meanByDraft(clean)).toEqual({ d1: 3 });
  });
  it("rejects out-of-range scores", () => {
    expect(itemsOf(Score).safeParse({ items: [{ draft_id: "d", criterion_id: "c", score: 7, rationale: "" }] }).success).toBe(false);
  });
  it("extracts JSON from fenced text", () => {
    expect(extractJson('here:\n```json\n{"items":[]}\n```')).toEqual({ items: [] });
  });
  it("clears downstream state when a step re-runs", () => {
    const s = { ...emptySession(), facts: [{ id: "f1", statement: "x", element_ids: [] }], scores: [{ draft_id: "d", criterion_id: "c", score: 3, rationale: "" }] };
    const c = clearFrom(s, 6);
    expect(c.facts).toHaveLength(1);
    expect(c.scores).toHaveLength(0);
  });
});
