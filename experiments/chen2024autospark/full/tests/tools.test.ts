import { describe, expect, it } from "vitest";
import { pca2d } from "../server/tools/reduce.ts";
import { tool4Evaluate, tool4Heatmap } from "../server/tools/relevance.ts";
import { aggregateCandidates, applyGroups, tool1BuildNetwork, tool1FilterWords, tool1RecommendCars, tool1RelatedWords } from "../server/tools/network.ts";
import { sanitizeSvg } from "../server/models.ts";
import { axisIndicesForMode, ALL_VISUAL_AXES } from "../shared/axes.ts";

const feedback = [
  { id: "a-1", carId: "a", source: "consumer" as const, text: "" },
  { id: "a-2", carId: "a", source: "critic" as const, text: "" },
  { id: "b-1", carId: "b", source: "consumer" as const, text: "" },
];
const recordWords = { "a-1": ["sporty", "aggressive"], "a-2": ["sporty", "good"], "b-1": ["elegant", "graceful", "good"] };

describe("tool_1", () => {
  it("aggregates, filters and merges candidates", () => {
    const c = aggregateCandidates(recordWords, feedback);
    expect(c.find((x) => x.word === "sporty")?.count).toBe(2);
    const f = tool1FilterWords(c, 1);
    expect(f.map((x) => x.word)).not.toContain("good");
    const merged = applyGroups(f, [{ canonical: "elegant", members: ["elegant", "graceful"] }, { canonical: "sporty", members: ["sporty"] }, { canonical: "aggressive", members: ["aggressive"] }]);
    expect(merged.find((m) => m.word === "elegant")?.count).toBe(2);
  });
  it("builds a network and retrieves", () => {
    const kept = applyGroups(tool1FilterWords(aggregateCandidates(recordWords, feedback), 1), [
      { canonical: "elegant", members: ["elegant", "graceful"] },
      { canonical: "sporty", members: ["sporty"] },
      { canonical: "aggressive", members: ["aggressive"] },
    ]);
    const emb = { sporty: [1, 0, 0], aggressive: [0.9, 0.1, 0], elegant: [0, 1, 0] };
    const net = tool1BuildNetwork(kept, recordWords, feedback, [
      { id: "a", name: "A", bodyStyle: "coupe", imageId: "car_a" },
      { id: "b", name: "B", bodyStyle: "sedan", imageId: "car_b" },
    ], emb);
    expect(net.wordCar.find((e) => e.word === "sporty" && e.carId === "a")?.weight).toBe(1);
    expect(tool1RelatedWords(net, "sporty", emb.sporty)[0].word).toBe("aggressive");
    expect(tool1RecommendCars(net, ["elegant"], {})[0].carId).toBe("b");
    // off-network word falls back to nearest embeddings
    expect(tool1RecommendCars(net, ["racy"], { racy: [1, 0.05, 0] })[0].carId).toBe("a");
  });
});

describe("tool_3", () => {
  it("projects into [0,1]^2 keeping clusters apart", () => {
    const pts = pca2d([[0, 0, 1], [0, 0.1, 1], [1, 1, 0], [1, 0.9, 0]]);
    expect(pts).toHaveLength(4);
    for (const p of pts) for (const v of p) expect(v).toBeGreaterThanOrEqual(0);
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    expect(d(pts[0], pts[1])).toBeLessThan(d(pts[0], pts[2]));
  });
});

describe("tool_4", () => {
  it("scores the patch whose masking removes the keyword as most relevant", () => {
    const kw = [1, 0];
    const rel = tool4Evaluate([1, 0.2], [[1, 0.2], [0.1, 1], [0.9, 0.3]], kw);
    expect(rel[1]).toBe(1);
    expect(rel[0]).toBe(0);
    expect(tool4Heatmap(rel, 300, 300, 3)).toContain("<svg");
  });
});

describe("misc", () => {
  it("sanitises generated svg", () => {
    expect(sanitizeSvg('<svg onload="x()"><script>alert(1)</script></svg>')).toBe("<svg></svg>");
  });
  it("mode slices are subsets of general", () => {
    expect(axisIndicesForMode("general")).toHaveLength(ALL_VISUAL_AXES.length);
    expect(axisIndicesForMode("color").every((i) => i >= 0)).toBe(true);
  });
});
