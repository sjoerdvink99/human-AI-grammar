import { describe, expect, it } from "vitest";
import { BACKGROUND_RGB, CATEGORY_COLORS } from "../src/domain/materials";
import type { Category } from "../src/domain/types";
import { composePrompt } from "../src/tools/compose";
import { extractPrompts, splitSentences } from "../src/tools/extract";
import { extractColorMasks } from "../src/tools/masks";
import { compositeInpaint, SvgValidationError, validateFragment, validateSvg } from "../src/tools/svg";

function image(w: number, h: number, paint: (x: number, y: number) => Category | null) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x, y);
      const rgb = c ? CATEGORY_COLORS[c] : BACKGROUND_RGB;
      data.set([...rgb, 255], (y * w + x) * 4);
    }
  return data;
}

describe("tool_3 extract: colour masks", () => {
  it("finds one mask per colour with the right area", () => {
    const data = image(600, 400, (x, y) => (x < 300 ? "water" : y < 200 ? "building" : null));
    const { colorMasks, layoutMap } = extractColorMasks(data, 600, 400);
    expect(colorMasks.map((m) => m.category).sort()).toEqual(["building", "water"]);
    const water = colorMasks.find((m) => m.category === "water")!;
    expect(water.areaFraction).toBeCloseTo(0.5, 2);
    expect(water.bbox).toEqual({ x: 0, y: 0, w: 300, h: 400 });
    expect(layoutMap[0]).toBe("W".repeat(15) + "B".repeat(15));
    expect(layoutMap[19]).toBe("W".repeat(15) + ".".repeat(15));
  });
});

describe("tool_3 extract: prompts", () => {
  const masks = extractColorMasks(image(600, 400, (x) => (x < 200 ? "water" : x < 400 ? "greenery" : null)), 600, 400).colorMasks;
  it("routes sentences to regions present in the masks", () => {
    const r = extractPrompts("A calm place for families. Add a wooden boardwalk over the pond. Lots of trees for shade. Tall towers please.", masks);
    expect(r.globalPrompt).toContain("calm place for families");
    expect(r.globalPrompt).toContain("Tall towers please"); // no building mask → stays global
    expect(r.localPrompts.find((l) => l.category === "water")!.text).toContain("boardwalk");
    expect(r.localPrompts.find((l) => l.category === "greenery")!.text).toContain("trees for shade");
    expect(r.localPrompts).toHaveLength(2);
  });
  it("splits sentences", () => {
    expect(splitSentences("One. Two! Three")).toEqual(["One", "Two", "Three"]);
  });
});

describe("tool_3 compose", () => {
  it("adds the style template and weights within 0..1", () => {
    const masks = extractColorMasks(image(600, 400, (x) => (x < 100 ? "water" : null)), 600, 400).colorMasks;
    const ex = extractPrompts("The lake should have reeds.", masks);
    const c = composePrompt(ex.globalPrompt, "blueprint", ex.localPrompts, masks);
    expect(c.styledPrompt).toContain("blueprint");
    expect(c.controlWeights.regions.water).toBeGreaterThan(0.8);
    expect(c.controlWeights.regions.building).toBe(0);
  });
});

describe("svg validation", () => {
  it("extracts and normalises an svg from model text", () => {
    const out = validateSvg('Here:\n```svg\n<svg viewBox="0 0 10 10"><g><rect width="5" height="5"/></g></svg>\n```');
    expect(out).toMatch(/^<svg[^>]*width="600" height="400" viewBox="0 0 600 400"/);
  });
  it("rejects scripts and external refs", () => {
    expect(() => validateSvg("<svg><script>alert(1)</script></svg>")).toThrow(SvgValidationError);
    expect(() => validateSvg('<svg><image href="https://x/y.png"/></svg>')).toThrow(SvgValidationError);
    expect(() => validateSvg('<svg><rect onclick="x()"/></svg>')).toThrow(SvgValidationError);
  });
  it("composites an inpaint fragment inside a clip path with prefixed ids", () => {
    const base = validateSvg('<svg><rect id="a" width="600" height="400"/></svg>');
    const frag = validateFragment('<g><defs><linearGradient id="g1"/></defs><rect fill="url(#g1)" width="50" height="50"/></g>');
    const out = compositeInpaint(base, frag, { stamps: [{ x: 10, y: 10, r: 5 }], bbox: { x: 5, y: 5, w: 10, h: 10 } }, "edit-1");
    expect(out).toContain('<clipPath id="edit-1-clip"><circle cx="10.0" cy="10.0" r="5.0"/></clipPath>');
    expect(out).toContain('id="edit-1-g1"');
    expect(out).toContain("url(#edit-1-g1)");
    expect(() => validateSvg(out)).not.toThrow();
  });
});
