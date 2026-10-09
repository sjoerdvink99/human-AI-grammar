import { describe, expect, it } from "vitest";
import { composeExport, composePrompts, filterRows, labelDistribution, matchRows, projectTexts, termFrequencies, toCSV } from "./tool1";
import { assignLabels } from "./tool2";
import { validatePrediction } from "../server/predict";
import type { Codebook, Prediction } from "./types";

const codebook: Codebook = {
  task: "Sentiment",
  textColumn: "t",
  goldColumn: "g",
  labels: [
    { name: "positive", definition: "good" },
    { name: "negative", definition: "bad" },
  ],
};

const preds: Prediction[] = [
  { id: "row-1", text: "Great battery, great screen", label: "positive", confidence: 0.95, rationale: "praise", gold: "positive" },
  { id: "row-2", text: "Battery died fast", label: "negative", confidence: 0.6, rationale: "complaint", gold: "positive" },
  { id: "row-3", text: "Screen cracked", label: "negative", confidence: 0.3, rationale: "damage", gold: "" },
];

describe("tool_1 compose (prompts)", () => {
  it("builds one prompt per row containing the text and all labels", () => {
    const prompts = composePrompts({ columns: ["t"], rows: [{ t: "hello world" }, { t: "x" }] }, codebook);
    expect(prompts).toHaveLength(2);
    expect(prompts[0].prompt).toContain("hello world");
    expect(prompts[0].prompt).toContain("- negative: bad");
  });
});

describe("model output validation", () => {
  it("repairs label case and clamps confidence", () => {
    expect(validatePrediction({ label: "Positive", confidence: 1.4, rationale: "r" }, codebook)).toEqual({
      label: "positive",
      confidence: 1,
      rationale: "r",
    });
  });
  it("rejects labels outside the codebook", () => {
    expect(() => validatePrediction({ label: "meh", confidence: 0.5, rationale: "" }, codebook)).toThrow();
  });
});

describe("tool_2 assign", () => {
  it("assigns confidence bands and agreement", () => {
    expect(assignLabels(preds)).toEqual([
      { id: "row-1", confidenceBand: "high", agreement: "agree" },
      { id: "row-2", confidenceBand: "medium", agreement: "disagree" },
      { id: "row-3", confidenceBand: "low", agreement: "no reference" },
    ]);
  });
});

describe("tool_1 translate / modify / select / match / compose", () => {
  const assessments = assignLabels(preds);
  it("counts the label distribution", () => {
    const bars = labelDistribution(preds, assessments, ["positive", "negative"]);
    expect(bars[1]).toMatchObject({ label: "negative", total: 2, byAgreement: { disagree: 1, "no reference": 1 } });
  });
  it("counts terms per label and excludes selected terms", () => {
    expect(termFrequencies(preds, "", [])[0]).toEqual({ term: "battery", count: 2 });
    expect(termFrequencies(preds, "", ["battery"]).map((t) => t.term)).not.toContain("battery");
    expect(termFrequencies(preds, "positive", []).map((t) => t.term)).toEqual(["battery", "great", "screen"]);
  });
  it("projects every row to finite 2D positions", () => {
    const pts = projectTexts(preds);
    expect(pts).toHaveLength(3);
    for (const p of pts) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
  });
  it("filters rows", () => {
    const f = { labels: ["negative"], agreements: [], minConfidence: 0.5, maxConfidence: 1 };
    expect(filterRows(preds, assessments, f).map((p) => p.id)).toEqual(["row-2"]);
  });
  it("matches all query terms", () => {
    expect([...matchRows(preds, "battery complaint")]).toEqual(["row-2"]);
    expect(matchRows(preds, "  ").size).toBe(0);
  });
  it("composes export tables", () => {
    expect(composeExport(preds, assessments, "disagreements").rows.map((r) => r.id)).toEqual(["row-2"]);
    const summary = composeExport(preds, assessments, "summary");
    expect(summary.rows.find((r) => r.label === "negative")).toMatchObject({ count: "2", precision_vs_reference: "0.000" });
    expect(toCSV({ columns: ["a"], rows: [{ a: 'x, "y"' }] })).toBe('a\n"x, ""y"""');
  });
});
