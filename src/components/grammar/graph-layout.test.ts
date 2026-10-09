import { describe, expect, it } from "vitest";
import { processGraph } from "@/domain/grammar/graph";
import { parseAll } from "@/domain/test-fixtures";
import { layoutGraph } from "./graph-layout";

const layoutOf = (expression: string) => {
  const graph = processGraph(parseAll(expression)[0]!);
  return { graph, layout: layoutGraph(graph, () => 40, () => 40) };
};

describe("layoutGraph", () => {
  it("draws no line between copies of a carried representation", () => {
    const { layout } = layoutOf(
      "(c_1: artifact language) + (p_1: instruction language) -> [model generate]~ -> (c_1: artifact language) + (d_1: artifact language) -> [human modify] -> (c_1: artifact language) + (d_2: artifact language) -> [model generate]~ -> (e_1: artifact language)",
    );
    expect(layout.strokes.every((stroke) => stroke.transform)).toBe(true);
    expect([...layout.boxes.keys()]).toEqual(["c_1@0", "p_1@0", "d_1@1", "c_1@2", "d_2@2", "e_1@3"]);
  });

  it("draws one arc and one band for a loop", () => {
    const { layout } = layoutOf(
      "(p_1: instruction language) -> [model generate]~ -> (p_1: instruction language) + (i_1: artifact visual) -> [human modify] -> (p_1: instruction language)",
    );
    expect(layout.strokes.filter((stroke) => stroke.key.startsWith("loop:"))).toHaveLength(1);
    expect(layout.labels.filter((label) => label.loop)).toHaveLength(1);
    expect(layout.bands).toHaveLength(1);
  });
});
