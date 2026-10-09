import { describe, expect, it } from "vitest";
import type { ConceptGraph } from "../src/shared/types";
import { addConcept, addLink, composeMap, matchLinkTargets, matchSuggestions } from "../src/shared/tool1";
import { composeParagraphs, composeSections, generateSentences, realizeProposition, selectChains } from "../src/shared/tool2";
import { deleteNode, renameNode } from "../src/shared/mapEdits";
import { validateExtract } from "../server/steps";

const r1 = "Chlorophyll absorbs light. Light energy drives photosynthesis. Photosynthesis produces glucose. Glucose fuels respiration.";
const r3: ConceptGraph = {
  nodes: [
    { id: "chlorophyll", label: "chlorophyll" },
    { id: "light-energy", label: "light energy" },
    { id: "photosynthesis", label: "photosynthesis" },
    { id: "glucose", label: "glucose" },
    { id: "respiration", label: "respiration" },
  ],
  edges: [
    { id: "a", source: "light-energy", target: "photosynthesis", relation: "enables" },
    { id: "b", source: "photosynthesis", target: "glucose", relation: "leads to" },
    { id: "c", source: "glucose", target: "respiration", relation: "enables" },
  ],
};
const r2 = r3.nodes.map((n) => n.label);

describe("process 1 — tool_1 compose", () => {
  it("keeps only selected concepts and their reference edges", () => {
    const r5 = composeMap(r3, ["photosynthesis", "glucose", "chlorophyll"]);
    expect(r5.nodes.map((n) => n.label).sort()).toEqual(["chlorophyll", "glucose", "photosynthesis"]);
    expect(r5.edges).toHaveLength(1);
    expect(r5.edges[0].relation).toBe("leads to");
  });
});

describe("process 2 — tool_1 match / modify", () => {
  it("suggests only concepts missing from the map, overlap first", () => {
    const r5 = composeMap(r3, ["light energy"]);
    const r6 = matchSuggestions([...r2, "solar light"], r5);
    expect(r6.map((s) => s.concept)).not.toContain("light energy");
    expect(r6[0].concept).toBe("solar light");
    const r5b = addConcept(r5, r6[0].concept);
    expect(r5b.nodes).toHaveLength(2);
    expect(addConcept(r5b, "Solar Light")).toBe(r5b); // no duplicates
  });
});

describe("process 3 — tool_1 match, tool_2 generate, tool_1 modify", () => {
  it("ranks reference neighbours first and adds new targets on commit", () => {
    const r5 = composeMap(r3, ["photosynthesis", "chlorophyll"]);
    const r9 = matchLinkTargets(r1, r3, r5, "photosynthesis");
    expect(r9[0].targetLabel).toBe("glucose");
    expect(r9[0].referenceRelation).toBe("leads to");
    const r13 = realizeProposition("photosynthesis", "leads to", "glucose");
    expect(r13).toBe("Photosynthesis leads to glucose.");
    const r5b = addLink(r5, r9[0], "leads to", r13);
    expect(r5b.nodes.some((n) => n.label === "glucose")).toBe(true);
    expect(r5b.edges.at(-1)!.proposition).toBe(r13);
    // already linked pair is no longer a candidate
    expect(matchLinkTargets(r1, r3, r5b, "photosynthesis").some((c) => c.targetLabel === "glucose")).toBe(false);
  });
});

describe("process 4 — human modify helpers", () => {
  it("renames and deletes", () => {
    const g = composeMap(r3, r2);
    expect(renameNode(g, "glucose", "sugar").nodes.find((n) => n.id === "glucose")!.label).toBe("sugar");
    const d = deleteNode(g, "photosynthesis");
    expect(d.edges.every((e) => e.source !== "photosynthesis" && e.target !== "photosynthesis")).toBe(true);
  });
});

describe("process 5 — tool_2 select/generate/compose", () => {
  it("covers every edge once and composes sections", () => {
    const g = composeMap(r3, r2);
    const r15 = selectChains(g);
    expect(r15.flatMap((c) => c.edgeIds).sort()).toEqual(g.edges.map((e) => e.id).sort());
    expect(r15).toHaveLength(1); // light energy → photosynthesis → glucose → respiration
    const r16 = generateSentences(g, r15);
    expect(r16).toHaveLength(3);
    const r17 = composeParagraphs(r15, r16, g);
    expect(r17[0].text).toContain("In turn, photosynthesis leads to glucose.");
    const r18 = composeSections(g, r15, r17);
    expect(r18[0].heading).toBe("Light energy");
  });
});

describe("model_1 extract validation", () => {
  it("drops invalid relations, duplicates and unknown endpoints", () => {
    const res = validateExtract({
      concepts: ["Glucose", "glucose", "ATP", "this is far too long to be a concept phrase really"],
      relations: [
        { source: "glucose", relation: "enables", target: "ATP" },
        { source: "glucose", relation: "eats", target: "ATP" },
        { source: "glucose", relation: "causes", target: "oxygen" },
      ],
    });
    expect(res.concepts).toEqual(["Glucose", "ATP"]);
    expect(res.graph.edges).toHaveLength(1);
  });
});
