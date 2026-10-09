import { describe, expect, it } from "vitest";
import type { AttributeDef, AttributeRecord } from "../shared/types.ts";
import { ABSTAIN, applyRules, parseRules, synthesize } from "../shared/rules.ts";
import { diagnose, evaluateRules, suggest } from "../server/evaluate.ts";
import { coerce, validateRecords, validateSchema } from "../server/extract.ts";
import { extractJson } from "../server/llm.ts";
import { encodePng } from "../server/demo.ts";

const schema: AttributeDef[] = [
  { name: "color", type: "categorical", values: ["red", "blue", "gray"], description: "", origin: "model" },
  { name: "count", type: "number", description: "", origin: "model" },
  { name: "filled", type: "boolean", description: "", origin: "model" },
];
const rec = (id: string, color: string, count: number, filled = true): AttributeRecord => ({ imageId: id, values: { color, count, filled } });
const records = [rec("a", "red", 1), rec("b", "red", 3), rec("c", "blue", 2), rec("d", "blue", 1), rec("e", "gray", 2), rec("f", "gray", 5, false)];
const vocab = ["warm", "cool", "neutral"];
const gold = { a: "warm", b: "warm", c: "cool", d: "cool", e: "neutral", f: "neutral" };

describe("rule DSL", () => {
  it("parses, validates and applies first-match rules", () => {
    const src = 'IF color = "red" THEN "warm"\n# comment\nIF count >= 2 AND filled = true THEN "cool" # trailing';
    const { rules, errors } = parseRules(src, schema, vocab);
    expect(errors).toEqual([]);
    expect(rules).toHaveLength(2);
    const { ruleLabels, firedBy } = applyRules(rules, records);
    expect(ruleLabels).toMatchObject({ a: "warm", b: "warm", c: "cool", d: ABSTAIN, e: "cool", f: ABSTAIN });
    expect(firedBy.b).toEqual([0, 1]);
  });
  it("reports unknown attributes, values, labels and bad ops", () => {
    const { errors } = parseRules('IF colour = "red" THEN "warm"\nIF color = "pink" THEN "hot"\nIF color > 2 THEN "warm"\nnonsense', schema, vocab);
    expect(errors.map((e) => e.line)).toEqual([1, 2, 2, 3, 4]);
  });
});

describe("synthesize", () => {
  it("learns rules that reproduce human labels", () => {
    const src = synthesize(schema, records, { a: "warm", c: "cool", e: "neutral", b: "warm" }, vocab);
    const { rules, errors } = parseRules(src, schema, vocab);
    expect(errors).toEqual([]);
    const { ruleLabels } = applyRules(rules, records);
    expect(ruleLabels.a).toBe("warm");
    expect(ruleLabels.c).toBe("cool");
    expect(ruleLabels.e).toBe("neutral");
  });
  it("is deterministic", () => {
    const h = { a: "warm", c: "cool", f: "neutral" };
    expect(synthesize(schema, records, h, vocab)).toBe(synthesize(schema, records, h, vocab));
  });
});

describe("evaluate / suggest / diagnose", () => {
  const { rules } = parseRules('IF color = "red" THEN "warm"\nIF count >= 2 THEN "cool"', schema, vocab);
  const { ruleLabels, firedBy } = applyRules(rules, records);
  it("computes coverage and precision", () => {
    const ev = evaluateRules(rules, ruleLabels, firedBy, gold, { a: "warm", e: "neutral" });
    expect(ev.overall.covered).toBe(5);
    expect(ev.rules[0].goldPrecision).toBe(1);
    expect(ev.rules[1].goldPrecision).toBeCloseTo(1 / 3);
    expect(ev.overall.trainAccuracy).toBe(0.5);
    const noTrain = evaluateRules(rules, ruleLabels, firedBy, gold, null);
    expect(noTrain.overall.trainAccuracy).toBeNull();
  });
  it("suggests disagreements first", () => {
    const human = { e: "neutral" };
    const ev = evaluateRules(rules, ruleLabels, firedBy, gold, human);
    const s = suggest(rules, ruleLabels, firedBy, ev, gold, human);
    expect(s[0]).toMatchObject({ imageId: "e", reason: "disagrees-with-human" });
    expect(s.some((x) => x.imageId === "d" && x.reason === "uncovered")).toBe(true);
  });
  it("diagnoses conditions", () => {
    const d = diagnose(rules, records, gold);
    expect(d.find((x) => x.rule === 1 && x.condition === -1)?.deltaGoldAccuracy).toBeLessThan(0);
  });
});

describe("extraction validation", () => {
  it("keeps user attributes, caps count, rejects label-restating attributes", () => {
    const raw = {
      attributes: [
        { name: "Main Color", type: "categorical", values: ["Red", "Blue"] },
        { name: "temperature", type: "categorical", values: ["warm", "cool"] },
        { name: "label", type: "boolean" },
        { name: "count", type: "number" },
        { name: "extra", type: "boolean" },
      ],
    };
    const s = validateSchema(raw, { goal: "", attributes: [{ name: "shape", type: "categorical", values: ["circle", "square"] }] }, { maxAttributes: 3, allowNewAttributes: true, batchSize: 4, notes: "" }, vocab);
    expect(s.map((a) => a.name)).toEqual(["shape", "main_color", "count"]);
    expect(s[1].values).toEqual(["red", "blue"]);
  });
  it("coerces record values and flags issues", () => {
    expect(coerce(schema[0], "Red").value).toBe("red");
    expect(coerce(schema[0], "pink").issue).toBeTruthy();
    expect(coerce(schema[1], "3").value).toBe(3);
    expect(coerce(schema[2], "yes").value).toBe(true);
    const recs = validateRecords({ records: [{ file: "x.png", values: { color: "blue", count: 2, filled: false } }] }, schema, [
      { id: "1", file: "x.png", name: "x" },
      { id: "2", file: "y.png", name: "y" },
    ]);
    expect(recs[0].values).toEqual({ color: "blue", count: 2, filled: false });
    expect(recs[1].issues?.[0]).toMatch(/no record/);
  });
  it("extracts JSON from fenced model output", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

it("encodes a valid PNG", () => {
  const png = encodePng(2, 2, new Uint8Array(12).fill(255));
  expect(png.subarray(1, 4).toString()).toBe("PNG");
});
