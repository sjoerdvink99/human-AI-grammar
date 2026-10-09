import { describe, expect, it } from "vitest";
import { normalize } from "./prevalence";
import type { Prevalence } from "./types";

const p: Prevalence = {
  counts: { a: { all: 4, x: 1 }, b: { all: 2, x: 2 } },
  slice_sizes: { all: 10, x: 4 },
  concept_totals: { a: 4, b: 2 },
  n_docs: 10,
};

describe("normalize", () => {
  it("raw counts scale to the max cell", () => {
    expect(normalize(p, ["a", "b"], ["all", "x"], "none").a.all).toBe(1);
  });
  it("by concept divides by concept total", () => {
    expect(normalize(p, ["a", "b"], ["all", "x"], "concept").a.x).toBe(0.25);
  });
  it("by slice divides by slice size", () => {
    expect(normalize(p, ["a", "b"], ["all", "x"], "slice").b.x).toBe(0.5);
  });
});
