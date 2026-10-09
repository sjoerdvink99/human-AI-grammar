import { describe, expect, it } from "vitest";
import { entry } from "../test-fixtures";
import { archetypeSummary } from "./archetypes";

const entries = [
  entry(1, "Writer", [
    "(p_1: instruction language) -> [human specify] -> (p_2: instruction language) -> [model generate]~ -> (d_1: artifact language)",
    "(d_1: artifact language) -> [human select] -> (s_1: selection language)",
  ]),
  entry(2, "Painter", [
    "(p_1: instruction language) -> [human specify] -> (p_2: instruction language) -> [model generate]~ -> (i_1: artifact visual) -> [model modify]~ -> (i_2: artifact visual)",
  ]),
];

describe("archetypeSummary", () => {
  it("groups processes by archetype in a fixed order", () => {
    const summary = archetypeSummary(entries);
    expect(summary.total).toBe(3);
    expect(summary.groups.map(({ key, refs }) => [key, refs.length])).toEqual([
      ["autonomous", 0],
      ["delegate", 2],
      ["analyse", 0],
      ["proactive", 0],
      ["cocreate", 0],
      ["curate", 0],
      ["manual", 1],
    ]);
  });

  it("counts systems and turn shapes within each archetype", () => {
    const delegate = archetypeSummary(entries).groups.find((group) => group.key === "delegate")!;
    expect(delegate.systems).toBe(2);
    expect(delegate.shapes).toEqual([{ turns: ["human", "model"], count: 2 }]);
  });
});
