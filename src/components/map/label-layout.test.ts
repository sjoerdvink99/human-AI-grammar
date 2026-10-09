import { describe, expect, it } from "vitest";
import { labelHeight, spreadLabels } from "./label-layout";

describe("spreadLabels", () => {
  it("keeps labels that do not collide in place", () => {
    const labels = [{ x: 0, y: 0, width: 40 }, { x: 100, y: 0, width: 40 }];
    expect(spreadLabels(labels)).toEqual(labels);
  });

  it("moves a colliding label to the nearest free row", () => {
    const [first, second] = spreadLabels([{ x: 0, y: 0, width: 80 }, { x: 20, y: 4, width: 80 }]);
    expect(first.y).toBe(0);
    expect(Math.abs(second.y - first.y)).toBeGreaterThanOrEqual(labelHeight);
  });
});
