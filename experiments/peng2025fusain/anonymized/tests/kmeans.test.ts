import { describe, expect, it } from "vitest";
import { kmeans, majority, type RGB } from "../src/tools/kmeans";

describe("segmentation clustering (tool_2 extract)", () => {
  it("separates two colours deterministically", () => {
    const px: RGB[] = [...Array(50).fill([250, 10, 10]), ...Array(50).fill([10, 10, 250])];
    const a = kmeans(px, 2);
    const b = kmeans(px, 2);
    expect(Array.from(a.assign)).toEqual(Array.from(b.assign));
    expect(new Set(Array.from(a.assign.slice(0, 50))).size).toBe(1);
    expect(a.assign[0]).not.toBe(a.assign[99]);
  });
  it("majority filter removes a lone speckle", () => {
    const l = new Uint8Array(9);
    l[4] = 1;
    expect(Array.from(majority(l, 3, 3, 2))).toEqual(Array(9).fill(0));
  });
});
