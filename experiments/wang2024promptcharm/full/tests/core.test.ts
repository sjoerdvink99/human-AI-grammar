import { describe, expect, it } from "vitest";
import { tokenize, phrases, replacePhrase, appendPhrases, removePhrase } from "../shared/prompt";
import { parseCrossAttention, scaleCrossAttention } from "../shared/crossAttention";
import { tool2MineNgrams, selectPopularModifiers } from "../server/tool2";
import { matchExamples, matchSimilarDissimilar } from "../server/tool1";
import { sanitizeSvg, compositeInpaint, extractSvg } from "../server/svg";
import { parseJsonObject } from "../server/model";
import { tool4RelatedTokens } from "../src/lib/tool4";

describe("prompt editing (tool_1)", () => {
  const p = "a cat on a sofa, oil painting, by greg rutkowski, 4k";
  it("tokenizes words", () => {
    expect(tokenize(p).map((t) => t.text)).toEqual(["a", "cat", "on", "a", "sofa", "oil", "painting", "by", "greg", "rutkowski", "4k"]);
  });
  it("splits phrases", () => expect(phrases(p).map((x) => x.text)).toEqual(["a cat on a sofa", "oil painting", "by greg rutkowski", "4k"]));
  it("replaces a modifier", () => expect(replacePhrase(p, "oil painting", "watercolor")).toBe("a cat on a sofa, watercolor, by greg rutkowski, 4k"));
  it("appends only new modifiers", () => expect(appendPhrases(p, ["4K", "bokeh"])).toBe(p + ", bokeh"));
  it("removes a modifier", () => expect(removePhrase(p, "4k")).toBe("a cat on a sofa, oil painting, by greg rutkowski"));
});

describe("cross-attention", () => {
  const svg = `<svg><rect data-attn="0:0.5 1:1 9:1"/><g data-attn="1:0.2"><circle/></g></svg>`;
  it("parses annotations and drops out-of-range tokens", () => {
    const ca = parseCrossAttention(svg, ["a", "cat"]);
    expect(ca.elements).toEqual([{ element: 0, weights: { 0: 0.5, 1: 1 } }, { element: 1, weights: { 1: 0.2 } }]);
  });
  it("scales selected tokens (runtime hook)", () => {
    const scaled = scaleCrossAttention(svg, 2, { 1: 2 });
    expect(parseCrossAttention(scaled, ["a", "cat"]).elements[0].weights).toEqual({ 0: 0.5, 1: 2 });
    const zero = scaleCrossAttention(svg, 2, { 1: 0 });
    expect(parseCrossAttention(zero, ["a", "cat"]).elements[1].weights).toEqual({});
  });
});

describe("tool_2 n-gram mining", () => {
  const db = [
    { id: "1", prompt: "a dog, by greg rutkowski, highly detailed" },
    { id: "2", prompt: "a cat, by greg rutkowski, highly detailed" },
    { id: "3", prompt: "a house of the dead, by greg rutkowski" },
  ];
  const f = tool2MineNgrams(db);
  it("counts 1-3 grams and drops stop-word-only phrases", () => {
    expect(f.find((r) => r.phrase === "by greg rutkowski")?.count).toBe(3);
    expect(f.find((r) => r.phrase === "of the")).toBeUndefined();
    expect(f.find((r) => r.phrase === "a")).toBeUndefined();
  });
  it("orders by frequency and selects popular modifiers", () => {
    expect(f[0].count).toBeGreaterThanOrEqual(f[1].count);
    const pop = selectPopularModifiers(f, 10, 2);
    expect(pop).toContain("by greg rutkowski");
    expect(pop).toContain("highly detailed");
    expect(pop).not.toContain("greg"); // subsumed by the trigram with the same count
  });
});

describe("tool_1 matching", () => {
  it("finds 3 similar and 3 dissimilar by cosine distance", () => {
    const e: Record<string, number[]> = { a: [1, 1, 0], b: [0.9, 1, 0.1], c: [0, 0, 1], d: [0.1, 0, 1], e: [1, 0.8, 0], f: [0, 0.2, 1], g: [0.5, 0.5, 0.5] };
    const r = matchSimilarDissimilar("a", e.a, e);
    expect(r.similar.map((x) => x.modifier).sort()).toEqual(["b", "e", "g"]);
    expect(r.similar.map((x) => x.modifier)).not.toContain("a");
    expect(r.dissimilar.map((x) => x.modifier).sort()).toEqual(["c", "d", "f"]);
  });
  it("retrieves DiffusionDB examples by modifier", () => {
    const db = [{ id: "1", prompt: "x, oil painting, 4k" }, { id: "2", prompt: "y, painting" }, { id: "3", prompt: "z, oil painting" }];
    expect(matchExamples(db, ["oil painting", "4k"]).map((e) => e.id)).toEqual(["1", "3"]);
  });
});

describe("generative output validation", () => {
  it("extracts and sanitizes SVG", () => {
    const s = sanitizeSvg(extractSvg(`Here:\n<svg viewBox="0 0 512 512" onload="x()"><script>bad()</script><rect/></svg> done`));
    expect(s).not.toMatch(/script|onload/);
    expect(s).toMatch(/width="512"/);
  });
  it("clips inpainted content to the mask and keeps the original", () => {
    const out = compositeInpaint(`<svg viewBox="0 0 512 512"><rect id="orig"/></svg>`, `<g data-attn="0:1"><circle r="5"/></g>`, [{ x: 10, y: 20, r: 5 }], "m1");
    expect(out).toContain(`<rect id="orig"/>`);
    expect(out).toContain(`<clipPath id="m1"><circle cx="10.0" cy="20.0" r="5.0"/></clipPath>`);
    expect(out).toContain(`clip-path="url(#m1)"`);
    expect(out).not.toContain("data-attn");
  });
  it("parses fenced JSON", () => expect(parseJsonObject<{ prompt: string }>("```json\n{\"prompt\":\"x\"}\n```").prompt).toBe("x"));
});

describe("tool_4 related tokens", () => {
  it("returns tokens with similar maps", () => {
    const maps = [[1, 0, 0, 0], [0.9, 0.1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0]];
    expect(tool4RelatedTokens(maps, 0)).toEqual([1]);
  });
});
