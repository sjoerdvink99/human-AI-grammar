import { describe, expect, it } from "vitest";
import { extractParagraph, extractAll, maxEntityNumber, entityLabels } from "../src/shared/extract";
import { evaluateParagraphs } from "../src/shared/evaluate";
import { buildParagraphGraphs, mergeGraphs, filterEntities, selectByHubs, matchEntityInMerged } from "../src/shared/graph";
import { matchNode, matchSpan, extractRelation } from "../src/shared/match";
import { insertParagraphs, moveParagraph, deleteParagraph, toParagraphs } from "../src/shared/compose";
import { translateFacts } from "../src/shared/formal";
import { parseJsonReply } from "../server/model";

const P1 = "[Photosynthesis ($N1)] [takes place in ($R1, $N1, $N2)] the [chloroplasts ($N2)], where [it ($N1)] [converts ($R2, $N1, $N3)] [light energy ($N3)].";
const P2 = "[Chloroplasts ($N2)] [contain ($R1, $N2, $N4)] [chlorophyll ($N4)].";

describe("tool extract (r4 -> r5 + r6 + r7)", () => {
  it("strips annotations and records offsets", () => {
    const ex = extractParagraph(P1, 0);
    expect(ex.plain).toBe("Photosynthesis takes place in the chloroplasts, where it converts light energy.");
    expect(ex.entities.map((e) => e.id)).toEqual(["N1", "N2", "N1", "N3"]);
    expect(ex.relations[1]).toMatchObject({ id: "R2", source: "N1", target: "N3", label: "converts" });
    const e = ex.entities[1];
    expect(ex.plain.slice(e.start, e.end)).toBe("chloroplasts");
  });
  it("prefers non-pronoun labels", () => {
    const labels = entityLabels([extractParagraph("[It ($N1)] and [the sun ($N1)]", 0)]);
    expect(labels.get("N1")).toBe("the sun");
  });
  it("finds max entity number", () => expect(maxEntityNumber(extractAll(toParagraphs([P1, P2])))).toBe(4));
});

describe("tool evaluate (r9)", () => {
  it("flags dangling relations and leftovers", () => {
    const ex = extractAll(toParagraphs([P1, "A [bad ($R1, $N1, $N9)] thing [broken ($N5]"]));
    const ev = evaluateParagraphs(ex);
    expect(ev[0].valid).toBe(true);
    expect(ev[1].valid).toBe(false);
    expect(ev[1].errors.join(" ")).toMatch(/N9/);
  });
});

describe("tool translate (r8) and graph tools", () => {
  const ex = extractAll(toParagraphs([P1, P2]));
  const graphs = buildParagraphGraphs(ex);
  it("builds one diagram per paragraph", () => {
    expect(graphs[0].nodes.map((n) => n.label)).toEqual(["Photosynthesis", "chloroplasts", "light energy"]);
    expect(graphs[0].edges).toHaveLength(2);
  });
  it("merges by id", () => {
    const m = mergeGraphs(graphs, "id");
    expect(m.nodes).toHaveLength(4);
    expect(m.nodes.find((n) => n.id === "N2")!.paragraphs).toEqual([0, 1]);
  });
  it("filters shared entities", () => {
    expect(new Set(filterEntities(ex, "shared").map((e) => e.id))).toEqual(new Set(["N2"]));
  });
  it("selects paragraphs by hubs and matches entities", () => {
    const m = mergeGraphs(graphs, "id");
    expect(selectByHubs(m, graphs, 1).length).toBeGreaterThan(0);
    expect(matchEntityInMerged(m, ex[1].entities[0], entityLabels(ex))).toEqual(["N2"]);
  });
});

describe("match tools", () => {
  const ex = extractParagraph(P1, 0);
  it("node -> spans", () => expect(matchNode(ex, 0, "N1").spans).toHaveLength(2));
  it("span -> nodes", () => {
    const i = ex.plain.indexOf("converts");
    expect(matchSpan(ex, 0, i, i + 3)!.nodeIds.sort()).toEqual(["N1", "N3"]);
  });
  it("relation -> endpoints", () => expect(extractRelation(ex, 0, "R1").nodeIds).toEqual(["N1", "N2"]));
});

describe("compose / modify", () => {
  it("renumbers relations on insert", () => {
    const ps = insertParagraphs(toParagraphs([P1]), 0, [P2]);
    expect(extractAll(ps)[1].relations[0].id).toBe("R3");
  });
  it("moves and deletes", () => {
    const ps = toParagraphs([P1, P2]);
    expect(moveParagraph(ps, 0, 1)[0].uid).toBe(ps[1].uid);
    expect(deleteParagraph(ps, 0)).toHaveLength(1);
  });
});

describe("formal translate (r19 -> r20)", () => {
  it("turns facts into sentences", () => {
    const r = translateFacts("converts(photosynthesis, light_energy).\nis_a(chlorophyll, pigment).\nrenewable(solar_power).\nnonsense");
    expect(r.text).toBe("Photosynthesis converts light energy. Chlorophyll is a pigment. Solar power is renewable.");
    expect(r.errors).toHaveLength(1);
  });
});

describe("model reply parsing", () => {
  it("handles fences", () => expect(parseJsonReply<{ a: number }>("sure\n```json\n{\"a\":1}\n```")).toEqual({ a: 1 }));
});
