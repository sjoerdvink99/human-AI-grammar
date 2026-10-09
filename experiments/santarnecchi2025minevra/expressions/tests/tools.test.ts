import { describe, expect, it } from "vitest";
import { composeAugmentedPrompt, composeSearchQuery, objectPhrase } from "../shared/compose.ts";
import { extractJson, sanitizeSvg, validatePrimitiveModel } from "../shared/validate.ts";
import { removeBackground } from "../shared/bgremove.ts";
import { modelThumbnailSvg } from "../shared/thumbnail.ts";
import { searchLocal, download } from "../server/library.ts";
import { CATALOG } from "../server/catalog.ts";

describe("tool_1 compose", () => {
  it("strips spoken framing", () => {
    expect(objectPhrase("Can you add a red chair here?")).toBe("a red chair");
    expect(objectPhrase("put a palm tree in the scene")).toBe("a palm tree");
  });
  it("builds an augmented prompt with the environment", () => {
    const p = composeAugmentedPrompt("add a wooden bench", "city");
    expect(p).toContain("A single wooden bench,");
    expect(p).toContain("city street");
    expect(p).toContain("white background");
  });
  it("builds a keyword search query", () => {
    expect(composeSearchQuery("could you please add a big red car", "city")).toBe("red car");
  });
});

describe("tool_4 execute (local library)", () => {
  it("finds models by name and tag", () => {
    expect(searchLocal("palm tree")[0].id).toBe("palm-tree");
    expect(searchLocal("chairs").map((h) => h.id)).toContain("wooden-chair");
    expect(searchLocal("zzz")).toEqual([]);
  });
  it("downloads a copy of the model", async () => {
    const a = await download("local", "rock");
    expect(a.kind).toBe("primitives");
  });
  it("every catalog model is valid and renders a thumbnail", () => {
    for (const e of CATALOG) {
      expect(() => validatePrimitiveModel(e.model)).not.toThrow();
      expect(modelThumbnailSvg(e.model)).toMatch(/^<svg[\s\S]*<polygon/);
    }
  });
});

describe("generative output validation", () => {
  it("normalises a model", () => {
    const m = validatePrimitiveModel({
      name: "thing",
      parts: [
        { shape: "cube", position: [0, 0.5, 0], scale: 1, color: "#f00" },
        { shape: "hexagon" },
        { shape: "sphere", position: ["a", 1e9, 0], color: "red" },
      ],
    });
    expect(m.parts).toHaveLength(2);
    expect(m.parts[0]).toMatchObject({ shape: "box", scale: [1, 1, 1], color: "#ff0000" });
    expect(m.parts[1].position).toEqual([0, 10, 0]);
    expect(m.parts[1].color).toBe("#9a9a9a");
  });
  it("rejects empty models", () => {
    expect(() => validatePrimitiveModel({ parts: [] })).toThrow();
  });
  it("sanitises svg", () => {
    const s = sanitizeSvg('text <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><image href="http://e/x.png"/><rect/></svg> tail');
    expect(s).not.toMatch(/script|onload|e\/x\.png/);
    expect(s).toMatch(/^<svg xmlns=/);
  });
  it("extracts fenced json", () => {
    expect(extractJson('Here:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
});

describe("tool_2 modify (background removal)", () => {
  it("removes a uniform background and crops to the object", () => {
    const w = 40, h = 40;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 10; y < 30; y++) for (let x = 15; x < 25; x++) data.set([200, 20, 20, 255], (y * w + x) * 4);
    const r = removeBackground({ width: w, height: h, data });
    expect(r.width).toBe(10 + 8);
    expect(r.height).toBe(20 + 8);
    expect(r.data[3]).toBe(0); // corner transparent
    const centre = ((r.height >> 1) * r.width + (r.width >> 1)) * 4;
    expect(Array.from(r.data.slice(centre, centre + 4))).toEqual([200, 20, 20, 255]);
  });
});
