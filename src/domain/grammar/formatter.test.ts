import { describe, expect, it } from "vitest";
import { notationLines } from "./formatter";
import { parseProcessOrThrow } from "./parser";

const expression =
  "(a_1: instruction language) -> [model generate] -> (a_1: instruction language) + (b_1: artifact visual) -> [human modify] -> (a_1: instruction language)";

describe("notationLines", () => {
  it("types a representation once and refers to it by identifier afterwards", () => {
    expect(notationLines(parseProcessOrThrow(expression))).toEqual([
      { text: "(a_1: instruction language)" },
      { text: "[model generate]", actor: "model" },
      { text: "(a_1) + (b_1: artifact visual)" },
      { text: "[human modify]", actor: "human" },
      { text: "(a_1)" },
    ]);
  });

  it("produces an expression that parses to the same process", () => {
    const process = parseProcessOrThrow(expression);
    const text = notationLines(process)
      .map((line) => line.text)
      .join(" -> ");
    expect(parseProcessOrThrow(text)).toEqual(process);
  });
});
