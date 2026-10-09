import { describe, expect, it } from "vitest";
import { addToKept, composeRefinement, renderPoster, selectNextCandidate, toCandidates, wrap } from "../src/tools";
import { callJSON } from "../server/model";
import { AnalogyRecordSchema } from "../src/schema";

const rec = {
  title: "Water pipes",
  sourceDomain: "Plumbing",
  explanation: "Voltage is like water pressure pushing water through pipes.",
  mappings: [{ source: "pressure", target: "voltage" }],
  limitations: "Electrons do not leak out of open wires.",
};

describe("tool steps", () => {
  it("select picks the next queued candidate (r8, r9, r10)", () => {
    const cands = toCandidates([{ record: rec, critique: "Clear but leaky." }, { record: { ...rec, title: "B" }, critique: "ok ok ok ok" }]);
    cands[0].status = "kept";
    const sel = selectNextCandidate(cands)!;
    expect(sel.record.title).toBe("B");
    expect(sel.currentCritique).toBe("ok ok ok ok");
    expect(selectNextCandidate(cands.map((c) => ({ ...c, status: "skipped" as const })))).toBeNull();
  });

  it("compose builds r10_2 and r13 from rating + instruction + history", () => {
    const { annotated, refinePrompt } = composeRefinement({
      record: rec, rating: 2, instruction: "  use cooking  ", history: [{ record: rec, rating: 3, instruction: "shorter" }],
    });
    expect(annotated.feedback).toEqual({ rating: 2, instruction: "use cooking" });
    expect(refinePrompt).toContain("2/5");
    expect(refinePrompt).toContain("use cooking");
    expect(refinePrompt).toContain("Round 1");
  });

  it("compose adds r14 to r15* without duplicates", () => {
    const k1 = addToKept([], "A");
    expect(addToKept(k1, "A")).toHaveLength(1);
    expect(addToKept(k1, "B")).toHaveLength(2);
  });

  it("renders an escaped SVG poster (r17)", () => {
    const svg = renderPoster("Overview <b>", { headline: "Head & tail", body: "Para one.\n\nPara two." });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("Head &amp; tail");
    expect(svg).toContain("Overview &lt;b&gt;");
  });

  it("wraps text", () => {
    expect(wrap("aaa bbb ccc", 7)).toEqual(["aaa bbb", "ccc"]);
  });
});

describe("model output validation", () => {
  it("extracts JSON, validates, retries once", async () => {
    const replies = ["Sure! {not json", "```json\n" + JSON.stringify(rec) + "\n```"];
    const prompts: string[] = [];
    const out = await callJSON("p", AnalogyRecordSchema, async (p) => (prompts.push(p), replies.shift()!));
    expect(out.title).toBe("Water pipes");
    expect(prompts[1]).toContain("previous reply was invalid");
  });
  it("throws after two invalid replies", async () => {
    await expect(callJSON("p", AnalogyRecordSchema, async () => "{}")).rejects.toThrow(/validation/);
  });
});
