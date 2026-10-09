import { describe, expect, it } from "vitest";
import { reviewChain, vegaChain, flashcardChain } from "../src/chain/presets";
import { buildRequest, downstreamOfLayer, fromStep, stepOrder, writeLayer, writePrompt } from "../src/chain/engine";
import { addStep, layout, removeLayer, toggleInput } from "../src/chain/edit";
import { fillTemplate, parseLabel, parseList, parseJsonObject, parseSubset } from "../server/ops";

describe("chain engine", () => {
  it("orders review chain steps extract → generate → compose", () => {
    expect(stepOrder(reviewChain()).map((s) => s.op)).toEqual(["extract", "generate", "compose"]);
  });

  it("puts the in-place Vega-Lite repair last", () => {
    expect(stepOrder(vegaChain()).map((s) => s.op)).toEqual(["translate", "extract", "evaluate", "modify"]);
  });

  it("P2: editing suggestions creates suggestions_2 and only compose is downstream", () => {
    let c = reviewChain();
    c = writeLayer(c, "problems", ["too much text"], "model");
    c = writeLayer(c, "suggestions", ["use fewer words"], "model");
    c = writeLayer(c, "friendly_review", "Nice!", "model");
    c = writeLayer(c, "suggestions", ["use fewer words", "add images"], "human");
    const sug = c.layers.find((l) => l.id === "suggestions")!;
    expect(sug.versions).toHaveLength(2);
    expect(sug.current).toBe(1);
    expect(c.layers.find((l) => l.id === "friendly_review")!.stale).toBe(true);
    expect(downstreamOfLayer(c, "suggestions").map((s) => s.id)).toEqual(["compose_review"]);
  });

  it("P3: editing the ideation prompt keeps v1 and reruns ideation + compose", () => {
    let c = writePrompt(reviewChain(), "ideation", "New prompt {{problems}}");
    const s = c.steps.find((x) => x.id === "ideation")!;
    expect(s.prompts).toHaveLength(2);
    expect(fromStep(c, "ideation").map((x) => x.id)).toEqual(["ideation", "compose_review"]);
    c = writeLayer(c, "problems", ["a", "b"], "model");
    expect(buildRequest(c, s)).toMatchObject({ prompt: "New prompt {{problems}}", eachOver: "problems", inputs: { problems: ["a", "b"] } });
  });

  it("refuses to run a step with empty inputs", () => {
    const c = flashcardChain();
    expect(() => buildRequest(c, c.steps[1])).toThrow(/empty/);
  });
});

describe("P4 chain editing", () => {
  it("adds a step with a default prompt that follows its connections", () => {
    let c = addStep(reviewChain(), "evaluate", "Critique", ["friendly_review"], "Critique", "text");
    const s = c.steps[c.steps.length - 1];
    expect(s.prompts[0]).toContain("{{friendly_review}}");
    c = toggleInput(c, s.id, "original_feedback");
    expect(c.steps.find((x) => x.id === s.id)!.prompts.at(-1)).toContain("{{original_feedback}}");
    expect(layout(c).steps[s.id].x).toBeGreaterThan(layout(c).layers["friendly_review"].x);
  });

  it("removing a layer removes its producer and disconnects consumers", () => {
    const c = removeLayer(reviewChain(), "suggestions");
    expect(c.steps.map((s) => s.id)).toEqual(["extract_problems", "compose_review"]);
    expect(c.steps[1].inputs).toEqual(["problems"]);
  });
});

describe("output validation", () => {
  it("parses lists from JSON or bullets", () => {
    expect(parseList('```json\n["a","b"]\n```')).toEqual(["a", "b"]);
    expect(parseList("- a\n2. b")).toEqual(["a", "b"]);
  });
  it("subset never invents rules", () => {
    expect(parseSubset("[2, 9, 2, 1]", ["r1", "r2", "r3"])).toEqual(["r1", "r2"]);
  });
  it("json output must parse", () => {
    expect(() => parseJsonObject("not json")).toThrow();
    expect(JSON.parse(parseJsonObject('Here: {"mark":"bar"}'))).toEqual({ mark: "bar" });
  });
  it("labels are restricted to the fixed set", () => {
    expect(parseLabel("SHORTHAND", ["shorthand", "phrase"])).toBe("shorthand");
    expect(() => parseLabel("unknown", ["shorthand", "phrase"])).toThrow();
  });
  it("fills templates with numbered lists", () => {
    expect(fillTemplate("P:\n{{p}}", { p: ["x", "y"] })).toBe("P:\n1. x\n2. y");
  });
});
