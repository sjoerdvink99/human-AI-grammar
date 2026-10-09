import { describe, expect, it } from "vitest";
import { executeClassifier, parseDsl, printDsl, DslError } from "../server/dsl";
import { enforceTrainingConstraints } from "../server/model";
import { parseJsonReply } from "../server/llm";
import { parseCsv } from "../server/csv";
import { sampleDocuments } from "../server/sample";
import { extractFeatures, extractPool } from "../server/tools/tool1_features";
import { composeTrainingSet, composeTrainingSetUpdate, extractNextInstance, extractSeedBatch } from "../server/tools/tool2_data";
import { evaluateInstance, translateExplanation } from "../server/tools/tool3_scoring";
import { applyFeedback, extractFeatureList, extractKwic, normalizeFeedback } from "../server/tools/tool4_tasks";
import type { TrainingRow } from "../server/types";

const DSL = `# test
label billing
  bias 0.1
  +2 "refund"
  +1.5 "charged"
label login
  +2 "password"
  -1 "refund"
`;

describe("DSL (r9)", () => {
  it("parses, prints and re-parses", () => {
    const c = parseDsl(DSL);
    expect(c.labels.map((l) => l.label)).toEqual(["billing", "login"]);
    expect(parseDsl(printDsl(c))).toEqual(c);
  });
  it("rejects bad lines with a line number", () => {
    expect(() => parseDsl("label a\n  2 refund")).toThrow(DslError);
    expect(() => parseDsl("label a\n  2 refund")).toThrow(/line 2/);
  });
  it("executes with whole-word matching", () => {
    const c = parseDsl(DSL);
    const ex = executeClassifier(c, "I was charged twice, refund please");
    expect(ex.top).toBe("billing");
    expect(ex.contributions.map((x) => x.term).sort()).toEqual(["charged", "refund", "refund"]);
    expect(executeClassifier(c, "refunding").contributions).toHaveLength(0);
  });
});

describe("model output validation", () => {
  const training: TrainingRow[] = [
    { id: "1", text: "refund my money", label: "billing", rationale: ["money"], avoid: ["my"], source: "seed" },
    { id: "2", text: "reset password", label: "login", rationale: [], avoid: [], source: "seed" },
  ];
  it("enforces labels, rationale and avoid terms", () => {
    const c = enforceTrainingConstraints(parseDsl(`label billing\n +1 "my"\nlabel other\n +1 "x"`), training);
    expect(c.labels.map((l) => l.label)).toEqual(["billing", "login"]);
    const billing = c.labels[0];
    expect(billing.terms.find((t) => t.term === "my")).toBeUndefined();
    expect(billing.terms.find((t) => t.term === "money")?.weight).toBeGreaterThanOrEqual(1);
  });
  it("extracts JSON from fenced replies", () => {
    expect(parseJsonReply<{ a: number }>('Sure:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
});

describe("tools", () => {
  const { documents } = sampleDocuments();
  const features = extractFeatures(documents);

  it("tool_1 extract builds a normalised document-term matrix (r4)", () => {
    expect(features).toHaveLength(documents.length);
    const norm = Math.sqrt(Object.values(features[0].tfidf).reduce((a, w) => a + w * w, 0));
    expect(norm).toBeCloseTo(1);
  });

  it("tool_2 extract picks a diverse seed batch (r5) and compose builds r8", () => {
    const batch = extractSeedBatch(features, 8);
    expect(new Set(batch).size).toBe(8);
    const r8 = composeTrainingSet(documents, documents.map((d) => d.id), batch, { [batch[0]]: "a", [batch[1]]: "b" });
    expect(r8.map((r) => r.label)).toEqual(["a", "b"]);
  });

  it("process 2 tool chain: pool, next instance, evaluate, translate, feedback", () => {
    const training: TrainingRow[] = [];
    const pool = extractPool(documents, training, DSL);
    expect(pool.size).toBe(documents.length);
    const inst = extractNextInstance(pool, documents)!;
    expect(inst).toBeTruthy();
    const ev = evaluateInstance(DSL, documents[0] && { ...inst, text: "refund the charged amount" }, "billing");
    expect(ev.confidence).toBeGreaterThan(0.5);
    const exp = translateExplanation(DSL, { ...inst, text: "refund the charged amount" }, "billing", ev);
    expect(exp[0]).toMatchObject({ term: "refund", supports: true });
    expect(exp.find((e) => e.label === "login")?.supports).toBe(true); // -1 for login supports billing
    expect(applyFeedback(DSL, { ...inst, text: "refund" }, "billing")).toBe("confirmed");
    expect(applyFeedback(DSL, { ...inst, text: "refund" }, "login")).toBe("corrected");
    expect(applyFeedback(DSL, { ...inst, text: "refund" }, "shipping")).toBe("new_label");
    const fb = normalizeFeedback({ rationale: ["Refund", "absent"], avoid: ["x"] }, { ...inst, text: "a refund" });
    expect(fb.rationale).toEqual(["refund"]);
    const r8 = composeTrainingSetUpdate([], inst, "billing", fb);
    expect(r8[0]).toMatchObject({ id: inst.id, label: "billing", rationale: ["refund"] });
  });

  it("tool_4 extract: keyword in context (r20) and feature list (r21)", () => {
    const kwic = extractKwic("refund", documents, []);
    expect(kwic.length).toBeGreaterThan(2);
    expect(kwic[0].match.toLowerCase()).toBe("refund");
    const list = extractFeatureList(features);
    expect(list.every((f) => f.df >= 2)).toBe(true);
  });
});

describe("csv", () => {
  it("handles quotes and embedded commas", () => {
    expect(parseCsv('id,text\n1,"a, ""b"""\n2,c\n')).toEqual([["id", "text"], ["1", 'a, "b"'], ["2", "c"]]);
  });
});
