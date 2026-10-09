import { describe, expect, it } from "vitest";
import { parseAll } from "../test-fixtures";
import { classify, countArchetypes, turns } from "./archetypes";

const chain = (...steps: string[]) =>
  parseAll(
    steps.reduce((expression, step, index) => {
      const [actor, operation] = step.split(" ");
      const generative = operation.endsWith("~");
      return `${expression} -> [${actor} ${operation.replace("~", "")}]${generative ? "~" : ""} -> (r_${index + 2}: artifact language)`;
    }, "(r_1: instruction language)"),
  )[0];

describe("turns", () => {
  it("drops tools and merges consecutive turns of one actor", () => {
    expect(turns(chain("human specify", "tool translate", "human select", "model generate", "model modify", "tool execute").transforms)).toEqual(["human", "model"]);
  });
});

describe("classify", () => {
  it.each([
    ["autonomous", ["tool extract", "tool compose"]],
    ["autonomous", ["model generate", "tool execute", "model modify"]],
    ["delegate", ["human specify", "tool translate", "model generate~"]],
    ["analyse", ["human select", "model extract", "tool compose"]],
    ["proactive", ["model generate", "human select"]],
    ["proactive", ["model generate", "human select", "model modify"]],
    ["cocreate", ["human specify", "model generate", "human modify", "model modify"]],
    ["cocreate", ["model generate", "human select", "model modify", "human evaluate"]],
    ["curate", ["human specify", "model generate", "human select"]],
    ["manual", ["human select", "tool execute", "human modify"]],
  ])("labels %s for %j", (expected, steps) => {
    expect(classify(chain(...steps))).toBe(expected);
  });
});

describe("countArchetypes", () => {
  it("counts every archetype, including absent ones", () => {
    expect(countArchetypes([chain("human select"), chain("human select"), chain("model generate")])).toEqual({
      autonomous: 1,
      delegate: 0,
      analyse: 0,
      proactive: 0,
      cocreate: 0,
      curate: 0,
      manual: 2,
    });
  });
});
