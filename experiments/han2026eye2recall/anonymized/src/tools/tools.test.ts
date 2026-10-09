import { describe, expect, it } from "vitest";
import { labelPatches, patchFeatures, type Pixels } from "./features.ts";
import { scorePatch, trainDetector } from "./train.ts";
import { extractRegions } from "./detect.ts";
import { selectNextImage, selectStudyImage } from "./select.ts";
import { appendTurns, composeSummaryPrompt } from "./compose.ts";
import type { Annotation, CollectionImage } from "../types.ts";

/** green image with a brown square at (sx, sy) of size s (in pixels) */
function synth(width: number, height: number, sx: number, sy: number, s: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inside = x >= sx && x < sx + s && y >= sy && y < sy + s;
      const n = ((x * 7 + y * 13) % 11) - 5;
      data[i] = inside ? 110 + n : 50 + n;
      data[i + 1] = inside ? 60 + n : 140 + n;
      data[i + 2] = inside ? 30 : 50;
      data[i + 3] = 255;
    }
  return { data, width, height };
}

const img = (id: string): CollectionImage => ({ id, name: `${id}.png`, src: "", width: 1, height: 1 });

describe("process 1 tools", () => {
  const train = synth(128, 96, 32, 32, 32);
  const ann: Annotation = { id: "a", imageId: "t", x: 32 / 128, y: 32 / 96, w: 32 / 128, h: 32 / 96 };
  const r3 = labelPatches(patchFeatures(train, "t"), [ann]);

  it("extracts labelled patches (r3)", () => {
    expect(r3.length).toBe(16 * 12);
    expect(r3.filter((p) => p.label === 1).length).toBe(16);
  });

  it("trains a detector (r4) that separates the classes", () => {
    const r4 = trainDetector(r3);
    expect(r4.metrics.accuracy).toBeGreaterThan(0.95);
  });

  it("extracts regions (r7) from a new image", () => {
    const r4 = trainDetector(r3);
    const test = synth(128, 96, 80, 64, 32);
    const r6 = patchFeatures(test, "x").map((p) => ({ ...p, score: scorePatch(r4, p.f) }));
    const r7 = extractRegions(r6, 0.5);
    expect(r7.length).toBe(1);
    expect(r7[0].x).toBeCloseTo(80 / 128, 2);
    expect(r7[0].position).toBe("lower right");
  });

  it("refuses to train without positives", () => {
    expect(() => trainDetector(r3.map((p) => ({ ...p, label: 0 as const })))).toThrow();
  });
});

describe("selection", () => {
  const imgs = [img("a"), img("b"), img("c")];
  const anns: Annotation[] = [{ id: "1", imageId: "a", x: 0, y: 0, w: 0.1, h: 0.1 }];
  it("selects first unannotated, unstudied image (r5)", () => {
    expect(selectStudyImage(imgs, anns, [])?.id).toBe("b");
    expect(selectStudyImage(imgs, anns, ["b"])?.id).toBe("c");
    expect(selectStudyImage(imgs, anns, [], "a")?.id).toBe("a");
  });
  it("validates the model recommendation (r24)", () => {
    expect(selectNextImage(imgs, "c", "b", ["b"], anns)?.id).toBe("c");
    expect(selectNextImage(imgs, "nonsense", "b", ["b"], anns)?.id).toBe("c");
    expect(selectNextImage(imgs, "b", "b", ["b"], anns)?.id).toBe("c");
  });
});

describe("compose", () => {
  it("appends non-empty turns to r17", () => {
    const t = appendTurns([], { speaker: "tutor", text: "Q?", source: "r13_1" }, { speaker: "learner", text: " ", source: "r16_1" });
    expect(t).toHaveLength(1);
  });
  it("builds r21 from transcript, current image and collection only", () => {
    const rec = composeSummaryPrompt([{ speaker: "learner", text: "brown", source: "r16_1" }], img("a"), [img("a"), img("b")], "set", ["a"], []);
    expect(rec.json).toBe(true);
    expect(JSON.stringify(rec.context)).toContain('"studied":true');
  });
});
