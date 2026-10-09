import { describe, expect, it } from "vitest";
import { parseAll } from "../test-fixtures";
import { actorWall } from "./actor-wall";

const options = { width: 10, cell: 4, cellGap: 1, processGap: 3, rowGap: 2 };

describe("actorWall", () => {
  const processes = parseAll(
    "(a_1: artifact language) -> [tool extract] -> (b_1: artifact language)",
    "(a_1: artifact language) -> [human modify] -> (a_2: artifact language) -> [model generate] -> (b_1: artifact language)",
    "(a_1: artifact language) -> [human select] -> (b_1: artifact language)",
  );

  it("counts every transformation by actor", () => {
    expect(actorWall(processes, options).counts).toEqual({ human: 2, model: 1, tool: 1 });
  });

  it("orders processes by their share of human steps and wraps rows without splitting a process", () => {
    const wall = actorWall(processes, options);
    expect(wall.paths.human).toBe("M0 0h4v4h-4zM0 6h4v4h-4z");
    expect(wall.paths.model).toBe("M5 6h4v4h-4z");
    expect(wall.paths.tool).toBe("M0 12h4v4h-4z");
    expect(wall.height).toBe(16);
  });
});
