import { describe, expect, it } from "vitest";
import { extractAttention, relatedTokens, tokenize } from "../shared/attention.ts";
import { appendModifiers, replaceModifier, splitModifiers } from "../shared/prompt.ts";
import { extractModifierFrequencies, selectPopularModifiers } from "../server/tools/modifiers.ts";
import { matchEntries, matchModifiers } from "../server/tools/match.ts";
import { compositeInpaint, maskRects, prefixIds, sanitizeSvg } from "../server/tools/svg.ts";
import { MASK_GRID } from "../shared/types.ts";

describe("prompt tools", () => {
  it("splits modifiers and replaces/appends", () => {
    const p = "a cat, oil painting, golden hour";
    expect(splitModifiers(p)).toEqual(["oil painting", "golden hour"]);
    expect(replaceModifier(p, "oil painting", "watercolor")).toBe("a cat, watercolor, golden hour");
    expect(appendModifiers(p, ["Golden Hour", "8k"])).toBe("a cat, oil painting, golden hour, 8k");
  });
});

describe("process 2", () => {
  it("counts modifiers and selects popular ones", () => {
    const entries = [
      { id: "1", prompt: "a, x, y", seed: 1 },
      { id: "2", prompt: "b, x", seed: 2 },
      { id: "3", prompt: "c, x, y, z", seed: 3 },
    ];
    const f = extractModifierFrequencies(entries);
    expect(f[0]).toEqual({ modifier: "x", count: 3 });
    expect(selectPopularModifiers(f, 10, 2)).toEqual(["x", "y"]);
    expect(matchEntries(entries, ["y", "z"]).map((e) => e.id)).toEqual(["3", "1"]);
  });
});

describe("attention (tool_3 extract, tool_4 match)", () => {
  const prompt = "a red fox, snow";
  const tokens = tokenize(prompt);
  it("tokenizes words", () => expect(tokens.map((t) => t.text)).toEqual(["a", "red", "fox", "snow"]));
  it("rasterises regions and normalises saliency", () => {
    const { attentionMaps, tokenSaliency } = extractAttention({
      tokens,
      regions: [[], [{ cx: 0.3, cy: 0.3, rx: 0.1, ry: 0.1, w: 0.8 }], [{ cx: 0.3, cy: 0.3, rx: 0.12, ry: 0.12, w: 1 }], [{ cx: 0.5, cy: 0.9, rx: 0.5, ry: 0.1, w: 0.5 }]],
    });
    expect(tokenSaliency[0]).toBe(0);
    expect(tokenSaliency.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(Math.max(...attentionMaps[2].flat())).toBeCloseTo(1);
    const rel = relatedTokens(attentionMaps, tokenSaliency, 2);
    expect(rel[0].index).toBe(1);
    expect(rel.some((r) => r.index === 3)).toBe(false);
  });
});

describe("modifier matching", () => {
  it("ranks similar and dissimilar", () => {
    const r = matchModifiers("a", [1, 0], { a: [1, 0], b: [0.9, 0.1], c: [0, 1] }, 1);
    expect(r.similar[0].modifier).toBe("b");
    expect(r.dissimilar[0].modifier).toBe("c");
  });
});

describe("svg tools", () => {
  it("sanitizes scripts and handlers", () => {
    const s = sanitizeSvg('```svg\n<svg onload="x()"><script>alert(1)</script><rect onclick="y" href="http://evil"/></svg>\n```');
    expect(s).not.toMatch(/script|onload|onclick|evil/);
    expect(s).toMatch(/width="512"/);
  });
  it("rejects non-svg", () => expect(() => sanitizeSvg("hello")).toThrow());
  it("prefixes ids", () => expect(prefixIds('<g id="a" fill="url(#a)"><use href="#a"/></g>', "p-")).toBe('<g id="p-a" fill="url(#p-a)"><use href="#p-a"/></g>'));
  it("composites only inside the mask", () => {
    const mask = Array.from({ length: MASK_GRID }, (_, y) => Array.from({ length: MASK_GRID }, (_, x) => y < 2 && x < 3));
    expect(maskRects(mask)).toEqual([{ x: 0, y: 0, w: 48, h: 16 }, { x: 0, y: 16, w: 48, h: 16 }]);
    const out = compositeInpaint('<svg viewBox="0 0 512 512"><rect id="r"/></svg>', '<svg viewBox="0 0 512 512"><circle/></svg>', mask);
    expect(out).toMatch(/clip-path="url\(#mask-/);
    expect(out).toMatch(/<circle\/>/);
  });
});
