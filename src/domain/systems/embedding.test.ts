import { describe, expect, it } from "vitest";
import { entry } from "../test-fixtures";
import { corpusPassages, fingerprint, nearest, neighborAgreement, normalizeLayout, passageKey, placeProcesses, quantize } from "./embedding";

const systems = [
  { paper: { citationKey: "a2024" }, processes: [{ name: "Draft", description: "Write a draft." }, { description: "Revise it." }] },
];

describe("corpusPassages", () => {
  it("keys each process by citation key and order", () => {
    expect(corpusPassages(systems)).toEqual([
      { key: "a2024#0", text: "Draft. Write a draft." },
      { key: "a2024#1", text: "Revise it." },
    ]);
  });
});

describe("fingerprint", () => {
  it("is stable and changes with the text", () => {
    const passages = corpusPassages(systems);
    expect(fingerprint(passages)).toBe(fingerprint(corpusPassages(systems)));
    expect(fingerprint(passages)).not.toBe(fingerprint([{ ...passages[0], text: "Other." }, passages[1]]));
  });
});

describe("normalizeLayout", () => {
  it("fits the layout in the unit square and keeps its aspect ratio", () => {
    expect(normalizeLayout([[0, 0], [4, 2], [2, 1]])).toEqual([[0, 0.25], [1, 0.75], [0.5, 0.5]]);
  });
});

describe("nearest", () => {
  it("ranks quantized vectors by cosine similarity", () => {
    const vectors = quantize([[1, 0], [0, 1], [0.6, 0.8]]);
    expect(nearest([0, 1], vectors, 2).map(({ index }) => index)).toEqual([1, 2]);
  });
});

describe("neighborAgreement", () => {
  it("compares how often neighbours from other groups share a label with chance", () => {
    const vectors = [[1, 0], [1, 0], [0, 1], [0, 1]];
    expect(neighborAgreement(vectors, ["a", "a", "b", "b"], [0, 1, 2, 3], 1)).toEqual({ neighbors: 1, observed: 1, chance: 0.5 });
    expect(neighborAgreement(vectors, ["a", "a", "b", "b"], [0, 0, 1, 1], 1)).toEqual({ neighbors: 1, observed: 0, chance: 0.5 });
  });
});

describe("placeProcesses", () => {
  it("joins map positions to parsed processes", () => {
    const system = entry(1, "Writer", ["(p_1: instruction language) -> [human specify] -> (p_2: instruction language) -> [model generate]~ -> (d_1: artifact language)"]);
    const [placed] = placeProcesses([system], { model: "m", fingerprint: "f", agreement: { neighbors: 1, observed: 0, chance: 0 }, points: [{ key: passageKey("writer", 0), x: 0.2, y: 0.8 }] });
    expect(placed).toMatchObject({ key: "writer#0", x: 0.2, y: 0.8, order: 0, archetype: "delegate", name: "Process 1" });
  });
});
