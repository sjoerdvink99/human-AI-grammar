import { describe, expect, it } from "vitest";
import { DEFAULT_EDIT_SETTINGS } from "../shared/types.js";
import { parseCliOutput } from "../server/model.js";
import { extractEdges, extractJson, guessPrompt, modifyImage, sanitizeSvg, validatePrompt } from "../server/steps.js";
import { convexHull, fitSize, simplify, strokeBounds } from "../web/geometry.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("output validation", () => {
  it("extracts JSON from fenced or chatty replies", () => {
    expect(extractJson('Sure!\n```json\n{"prompt":"a cat"}\n```')).toEqual({ prompt: "a cat" });
    expect(extractJson('here: {"a":1} done')).toEqual({ a: 1 });
    expect(() => extractJson("no json")).toThrow();
  });

  it("sanitizes SVG and forces the image coordinate system", () => {
    const svg = sanitizeSvg(
      '<svg viewBox="0 0 10 10" width="10" onload="x()"><script>alert(1)</script><image href="http://x/y.png"/><rect fill="red"/></svg>',
      200,
      100,
    );
    expect(svg).not.toMatch(/script|onload|<image|http:\/\/x/);
    expect(svg).toMatch(/width="200" height="100" viewBox="0 0 200 100"/);
    expect(svg).toMatch(/xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(() => sanitizeSvg("not svg", 1, 1)).toThrow();
  });

  it("validates prompts", () => {
    expect(validatePrompt('  "a red  balloon" ')).toBe("a red balloon");
    expect(() => validatePrompt("  ")).toThrow();
    expect(validatePrompt("x".repeat(500)).length).toBe(200);
  });

  it("parses CLI JSON envelopes", () => {
    expect(parseCliOutput('{"type":"result","result":"hi","is_error":false}')).toBe("hi");
    expect(() => parseCliOutput('{"is_error":true,"result":"boom"}')).toThrow(/boom/);
  });
});

describe("model steps use one prompt per operation", () => {
  it("model_1 guesses a prompt from image + strokes", async () => {
    let seen: string[] = [];
    const out = await guessPrompt(
      { image: PNG, strokesOverlay: PNG, strokes: [{ kind: "color", color: "#ff0000", size: 10, points: [{ x: 1, y: 1 }] }], settings: DEFAULT_EDIT_SETTINGS },
      async (c) => {
        expect(c.role).toBe("model_1");
        seen = c.images.map((i) => i.name);
        expect(c.prompt).toContain("#ff0000");
        return '{"prompt":"a red kite"}';
      },
    );
    expect(out.prompt).toBe("a red kite");
    expect(seen).toEqual(["image.png", "strokes.png"]);
  });

  it("model_2 returns a sanitized edge SVG", async () => {
    const out = await extractEdges({ image: PNG, width: 64, height: 32 }, async () => '{"svg":"<svg><path d=\\"M0 0L5 5\\" stroke=\\"white\\"/></svg>"}');
    expect(out.svg).toContain('viewBox="0 0 64 32"');
  });

  it("model_3 add requires a prompt; subtract does not", async () => {
    const base = { image: PNG, edgeCondition: PNG, colorCondition: PNG, mask: PNG, width: 8, height: 8 };
    const reply = async () => '{"svg":"<svg><rect/></svg>","summary":"done"}';
    await expect(modifyImage({ ...base, mode: "add" }, reply)).rejects.toThrow(/prompt/);
    const sub = await modifyImage({ ...base, mode: "subtract" }, async (c) => {
      expect(c.prompt).toContain("REMOVE");
      expect(c.images.map((i) => i.name)).toEqual(["image.png", "mask.png", "edges.png", "colors.png"]);
      return reply();
    });
    expect(sub.summary).toBe("done");
  });
});

describe("translate geometry", () => {
  it("convex hull", () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 2 }]);
    expect(hull).toHaveLength(4);
  });
  it("bounds, simplify, fit", () => {
    expect(strokeBounds([{ kind: "edge", color: "", size: 2, points: [{ x: 5, y: 5 }] }], 1)).toEqual({ x: 3, y: 3, w: 4, h: 4 });
    expect(simplify([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 3, y: 0 }])).toHaveLength(2);
    expect(fitSize(1024, 512)).toEqual({ width: 512, height: 256 });
  });
});
