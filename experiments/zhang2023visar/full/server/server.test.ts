import { describe, expect, it } from "vitest";
import * as P from "./prompts";
import * as V from "./validate";

describe("validation of generative outputs", () => {
  it("extracts JSON wrapped in fences or prose", () => {
    expect(V.extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(V.extractJson('Sure! {"a":[1]} hope that helps')).toEqual({ a: [1] });
    expect(() => V.extractJson("no json here")).toThrow(V.ValidationError);
  });

  it("validates string lists", () => {
    expect(V.stringList({ aspects: [" a ", "a", "b", ""] }, "aspects")).toEqual(["a", "b"]);
    expect(() => V.stringList({ aspects: [] }, "aspects")).toThrow();
    expect(() => V.stringList({ other: ["x"] }, "aspects")).toThrow();
  });

  it("restricts evidence to ethos/pathos/logos/example", () => {
    const r = V.evidence({ evidence: [{ type: "Logos", text: "data" }, { type: "kairos", text: "timing" }] });
    expect(r).toEqual([{ type: "logos", text: "data" }]);
    expect(() => V.evidence({ evidence: [{ type: "kairos", text: "x" }] })).toThrow();
  });

  it("accepts an empty fallacy verdict", () => {
    expect(V.fallacies({ fallacies: [] })).toEqual([]);
  });
});

describe("prompt construction", () => {
  it("includes parent-node content in component prompts", () => {
    const p = P.draftPrompt({ nodeId: "x", text: "Fewer crashes", kind: "point", ancestors: [{ text: "Ban cars", kind: "claim" }, { text: "Health", kind: "aspect" }] });
    expect(p).toContain("Ban cars");
    expect(p).toContain("Health");
    expect(p).toContain("Fewer crashes");
  });

  it("uses kind-specific drafting tasks", () => {
    expect(P.draftPrompt({ nodeId: "x", text: "c", kind: "counterargument", ancestors: [] })).toMatch(/rebuts/);
    expect(P.draftPrompt({ nodeId: "x", text: "e", kind: "evidence", evidenceType: "pathos", ancestors: [] })).toMatch(/pathos/);
  });

  it("keeps refinement history in the prompt", () => {
    const p = P.refinementPrompt("para", "shorter", [{ instruction: "formal", text: "v1" }]);
    expect(p).toContain("formal");
    expect(p).toContain("shorter");
  });
});
