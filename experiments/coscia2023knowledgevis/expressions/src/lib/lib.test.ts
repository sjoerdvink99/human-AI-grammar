import { describe, expect, it } from "vitest";
import { composePrompts, validateGrid } from "./compose";
import { clusterPrompts } from "./cluster";
import { applyFilters, DEFAULT_FILTERS } from "./filter";
import { matchWords } from "./search";
import { composeExportTable, serializeExport } from "./export";
import { buildSetView, buildScatter, defaultPositions, orderedPrompts } from "./views";
import { validatePredictions } from "../../server/predict";
import type { PredictionRow } from "../types";

const row = (promptId: string, word: string, probability: number, rank = 1, value = promptId): PredictionRow => ({
  promptId, prompt: `${promptId} [BLANK]`, template: "{X} [BLANK]", value, rank, word, probability,
});

const rows: PredictionRow[] = [
  row("a", "doctor", 0.5), row("a", "nurse", 0.2, 2),
  row("b", "doctor", 0.4), row("b", "nurse", 0.3, 2),
  row("c", "dancer", 0.6), row("c", "singer", 0.2, 2),
];

describe("compose", () => {
  it("builds the cartesian product and respects disabled cells", () => {
    const p = composePrompts({ templates: ["The {X} is a [BLANK].", "Plain [BLANK]."], values: ["man", "woman"], disabled: ["0:1"] });
    expect(p.map((x) => x.text)).toEqual(["The man is a [BLANK].", "Plain [BLANK]."]);
  });
  it("requires exactly one blank", () => {
    expect(validateGrid({ templates: ["no blank"], values: [], disabled: [] })).toHaveLength(1);
  });
});

describe("cluster", () => {
  it("groups prompts with similar predictions", () => {
    const c = clusterPrompts(rows, ["a", "b", "c"], { numClusters: 2, similarity: "cosine" });
    const of = Object.fromEntries(c.map((x) => [x.promptId, x.cluster]));
    expect(of.a).toBe(of.b);
    expect(of.c).not.toBe(of.a);
  });
});

describe("filters, search, export, views", () => {
  const clusters = clusterPrompts(rows, ["a", "b", "c"], { numClusters: 2, similarity: "jaccard" });
  it("filters by probability and cluster", () => {
    expect(applyFilters(rows, clusters, { ...DEFAULT_FILTERS, minProbability: 0.35 })).toHaveLength(3);
    expect(applyFilters(rows, clusters, { ...DEFAULT_FILTERS, clusters: [1] }).every((r) => r.promptId === "c")).toBe(true);
  });
  it("matches substrings", () => {
    expect([...matchWords(rows, "NUR").words]).toEqual(["nurse"]);
  });
  it("exports csv with cluster", () => {
    const { body } = serializeExport(composeExportTable(rows, clusters), "csv");
    expect(body.split("\n")[0]).toContain("cluster");
    expect(body.split("\n")).toHaveLength(7);
  });
  it("sorts set view and positions words", () => {
    const prompts = orderedPrompts(rows, clusters, ["a", "b", "c"]);
    const sv = buildSetView(rows, prompts, "alphabetical");
    expect(sv.words.map((w) => w.word)).toEqual(["dancer", "doctor", "nurse", "singer"]);
    const pts = buildScatter(sv.words, prompts, defaultPositions(prompts));
    expect(pts).toHaveLength(4);
  });
});

describe("validatePredictions", () => {
  it("drops invalid words, dedupes, normalises and truncates", () => {
    const out = validatePredictions(
      [{ word: "Doctor", probability: 0.9 }, { word: "doctor", probability: 0.5 }, { word: "two words", probability: 0.4 }, { word: "nurse", probability: 0.6 }, { word: "x", probability: "bad" }],
      2,
    );
    expect(out.map((o) => o.word)).toEqual(["doctor", "nurse"]);
    expect(out.reduce((s, o) => s + o.probability, 0)).toBeCloseTo(1);
  });
});
