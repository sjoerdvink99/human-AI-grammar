import { describe, expect, it } from "vitest";
import { emptyState, reducer } from "../src/state";

describe("r3 versions", () => {
  it("keeps earlier canvas versions for undo/redo", () => {
    let s = emptyState();
    const layer = { id: "a", kind: "image" as const, name: "a", src: "x", x: 0, y: 0, w: 1, h: 1, opacity: 1, visible: true };
    s = reducer(s, { type: "commitCanvas", canvas: { layers: [layer] } });
    expect(s.history).toHaveLength(2);
    s = reducer(s, { type: "undo" });
    expect(s.history[s.cursor].layers).toHaveLength(0);
    s = reducer(s, { type: "redo" });
    expect(s.history[s.cursor].layers).toHaveLength(1);
  });
});
