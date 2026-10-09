import { describe, expect, it } from "vitest";
import {
  agreement, composeGenerationRequests, composeJudgeRequests, extractSetup, fillPrompt, gradeKey, heatmapMatrix,
  highlightSegments, kmeans, parsePairs, stratifiedSample, summarizeByCriterion, summarizeExperiment, summarizeMeta, validateEvaluations,
} from "../shared/tools";

const inputs = [{ id: "a", text: "hello" }, { id: "b", text: "bye" }];
const configs = [{ id: "c1", name: "A", model: "haiku" as const, system: "s" }, { id: "c2", name: "B", model: "sonnet" as const, system: "t" }];
const criteria = [{ id: "k1", name: "Clarity", description: "clear" }, { id: "k2", name: "Tone", description: "nice" }];

describe("compose (r6, r8)", () => {
  it("fills the placeholder or appends", () => {
    expect(fillPrompt("Say {{input}}!", "hi")).toBe("Say hi!");
    expect(fillPrompt("Say", "hi")).toBe("Say\n\nhi");
  });
  it("crosses inputs × configs × reps", () => {
    const r = composeGenerationRequests("P {{input}}", inputs, configs, { repetitions: 2 });
    expect(r).toHaveLength(8);
    expect(r[0]).toMatchObject({ inputId: "a", configId: "c1", rep: 0, model: "haiku", prompt: "P hello" });
  });
  it("one judge request per output with all criteria", () => {
    const r = composeJudgeRequests("task", [{ id: "o1", inputId: "b", configId: "c1", rep: 0, text: "x" }], inputs, criteria);
    expect(r).toEqual([{ outputId: "o1", task: "task", input: "bye", output: "x", criteria }]);
  });
});

describe("validation of judge output (r9)", () => {
  it("clamps scores, drops non-verbatim evidence, fills missing criteria", () => {
    const req = { outputId: "o", task: "", input: "", output: "The cat sat.", criteria };
    const ev = validateEvaluations(req, [{ criterionId: "k1", score: 9, rationale: "ok", evidence: ["cat sat", "dog"] }]);
    expect(ev[0]).toMatchObject({ score: 5, evidence: ["cat sat"] });
    expect(ev[1].score).toBe(1);
  });
});

describe("aggregation (r10, r29, r36, r41)", () => {
  const outs = [{ id: "o1", inputId: "a", configId: "c1", rep: 0, text: "" }, { id: "o2", inputId: "b", configId: "c1", rep: 0, text: "" }];
  const evs = [
    { outputId: "o1", criterionId: "k1", score: 5, rationale: "", evidence: [] },
    { outputId: "o2", criterionId: "k1", score: 2, rationale: "", evidence: [] },
  ];
  it("summarizes per config × criterion", () => {
    expect(summarizeByCriterion(outs, evs)).toEqual([{ configId: "c1", criterionId: "k1", mean: 3.5, passRate: 0.5, n: 2 }]);
  });
  it("computes agreement and kappa", () => {
    const a = agreement({ [gradeKey("o1", "k1")]: "pass", [gradeKey("o2", "k1")]: "fail" }, evs, criteria);
    expect(a[0]).toMatchObject({ n: 2, agreement: 1, kappa: 1 });
    expect(a[1].n).toBe(0);
  });
  it("summarizes experiments by cluster and builds heatmap", () => {
    const s = summarizeExperiment(outs, evs, { a: "C1", b: "C2" });
    expect(s.perCluster).toEqual({ C1: 5, C2: 2 });
    const m = heatmapMatrix(s.cells, null);
    expect(m).toEqual({ rows: ["c1"], cols: ["C1", "C2"], values: [[5, 2]] });
  });
  it("summarizes meta verdicts", () => {
    const m = summarizeMeta(evs, [{ outputId: "o1", criterionId: "k1", agrees: true, suggestedScore: 4, reason: "" }, { outputId: "o2", criterionId: "k1", agrees: false, suggestedScore: 4, reason: "" }]);
    expect(m[0]).toMatchObject({ agreementRate: 0.5, meanAbsDiff: 1.5 });
  });
});

describe("clustering and sampling (r14, r2, r31)", () => {
  it("k-means separates obvious groups", () => {
    const a = kmeans([[0, 0], [0, 1], [10, 10], [10, 11]], 2, 3);
    expect(a[0]).toBe(a[1]); expect(a[2]).toBe(a[3]); expect(a[0]).not.toBe(a[2]);
  });
  it("stratified sample takes per cluster", () => {
    const items = ["1", "2", "3", "4"].map((id) => ({ id, text: id }));
    const s = stratifiedSample(items, { 1: "C1", 2: "C1", 3: "C2", 4: "C2" }, null, 1, 5);
    expect(s).toHaveLength(2);
    expect(new Set(s.map((x) => ({ 1: "C1", 2: "C1", 3: "C2", 4: "C2" } as any)[x.id])).size).toBe(2);
  });
});

describe("misc", () => {
  it("highlights evidence spans", () => {
    expect(highlightSegments("abc def abc", ["abc"])).toEqual([{ text: "abc", hit: true }, { text: " def ", hit: false }, { text: "abc", hit: true }]);
  });
  it("extracts setup from history", () => {
    const s = extractSetup({ id: "r", at: "", configs, criteria, summaries: [] });
    expect(s.configs).toEqual(configs); expect(s.configs).not.toBe(configs);
  });
  it("parses imported pairs", () => {
    expect(parsePairs('{"input":"q","output":"a"}\n{"input":"q2","output":"a2"}')).toHaveLength(2);
    expect(parsePairs("q\ta")).toEqual([{ input: "q", output: "a" }]);
  });
});
