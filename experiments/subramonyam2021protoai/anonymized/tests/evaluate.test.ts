import { describe, it, expect } from "vitest";
import { evaluateRows, normalizeValue, validateRequest, buildPrompt } from "../server/evaluate.ts";
import type { EvaluationSpec, Table } from "../shared/types.ts";

const dataset: Table = { columns: ["id", "review"], rows: [{ id: 1, review: "great" }, { id: 2, review: "awful" }] };
const spec: EvaluationSpec = {
  templateId: "sentiment", targetColumns: ["review"], criteria: "sentiment", outputType: "label",
  labels: ["positive", "negative"], scaleMin: 1, scaleMax: 5, outputColumn: "sentiment", includeRationale: true,
};

describe("model evaluate (r3 + r2 + r4 -> r5)", () => {
  it("enforces label and range constraints", () => {
    expect(normalizeValue(spec, "Positive")).toBe("positive");
    expect(normalizeValue(spec, "meh")).toBeNull();
    expect(normalizeValue({ ...spec, outputType: "score" }, 9)).toBeNull();
    expect(normalizeValue({ ...spec, outputType: "score" }, "3")).toBe(3);
  });
  it("validates the request", () => {
    expect(validateRequest({ selection: "sentiment", dataset, spec: { ...spec, targetColumns: [] } })).toMatch(/column/);
    expect(validateRequest({ selection: "sentiment", dataset, spec })).toBeNull();
  });
  it("prompt contains only target columns", () => {
    const p = buildPrompt(undefined, spec, [{ index: 0, row: { id: 1, review: "great", secret: "x" } as any }]);
    expect(p).toContain("great");
    expect(p).not.toContain("secret");
  });
  it("retries invalid rows and fills r5", async () => {
    let calls = 0;
    const fake = async (prompt: string) => {
      calls++;
      if (calls === 1) return '```json\n{"results":[{"row":0,"value":"positive","rationale":"r"},{"row":1,"value":"bad"}]}\n```';
      expect(prompt).not.toContain('"row":0');
      return '{"results":[{"row":1,"value":"negative","rationale":"r2"}]}';
    };
    const warnings: string[] = [];
    const r5 = await evaluateRows({ selection: "sentiment", dataset, spec }, () => {}, warnings, fake);
    expect(r5.columns).toEqual(["id", "review", "sentiment", "sentiment_rationale"]);
    expect(r5.rows.map((r) => r.sentiment)).toEqual(["positive", "negative"]);
    expect(warnings).toHaveLength(0);
  });
});
