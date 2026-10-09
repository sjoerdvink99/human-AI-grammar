import { describe, expect, it } from "vitest";
import { isVisible, placementOf, viewBox, type SceneObject } from "./scene";
import { frames, storyLines, storyProcess } from "./story";
import { loops } from "@/domain/grammar/features";

const objects: SceneObject[] = ["prompt", "images", "image", "palette"];

describe("story", () => {
  it("ends by looping back to the prompt", () => {
    expect(loops(storyProcess)).toEqual([{ step: 3, to: 0 }]);
    expect(storyLines).toHaveLength(9);
  });
});

describe("scene", () => {
  it("adds objects frame by frame and never removes one", () => {
    const counts = frames.map((frame) => objects.filter((object) => isVisible(object, frame)).length);
    expect(counts).toEqual([1, 2, 3, 4, 4, 4]);
  });

  it("keeps every object inside the view box", () => {
    for (const frame of frames) {
      for (const object of objects) {
        const { x, y } = placementOf(object, frame);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(viewBox.width);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(viewBox.height);
      }
    }
  });
});
