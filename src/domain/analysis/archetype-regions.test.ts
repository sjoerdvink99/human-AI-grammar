import { describe, expect, it } from "vitest";
import type { ArchetypeKey } from "../grammar/archetypes";
import { archetypeRegions, type LocatedArchetype } from "./archetype-regions";

const cluster = (archetype: ArchetypeKey, x: number, y: number, count: number): LocatedArchetype[] =>
  Array.from({ length: count }, (_, index) => ({ archetype, x: x + ((index % 4) - 1.5) * 0.01, y: y + (Math.floor(index / 4) - 1.5) * 0.01 }));

describe("archetypeRegions", () => {
  it("finds where each archetype is over-represented", () => {
    const regions = archetypeRegions([...cluster("manual", 0.2, 0.2, 16), ...cluster("delegate", 0.8, 0.8, 16)]);
    expect(regions.map(({ archetype }) => archetype)).toEqual(["delegate", "manual"]);
    const manual = regions.find(({ archetype }) => archetype === "manual")!;
    expect(manual.peak.x).toBeCloseTo(0.2, 1);
    expect(manual.peak.y).toBeCloseTo(0.2, 1);
    expect(manual.peak.lift).toBeCloseTo(2);
  });

  it("keeps only the connected area around the strongest point", () => {
    const points = [...cluster("manual", 0.2, 0.2, 16), ...cluster("manual", 0.8, 0.8, 8), ...cluster("delegate", 0.5, 0.5, 24)];
    const manual = archetypeRegions(points).find(({ archetype }) => archetype === "manual")!;
    expect(manual.cells.every(({ column }) => column < 20)).toBe(true);
  });

  it("finds no region when archetypes are evenly mixed", () => {
    const mixed = cluster("manual", 0.5, 0.5, 16).map((point, index) => ({ ...point, archetype: index % 2 ? "manual" : "delegate" }) as LocatedArchetype);
    expect(archetypeRegions(mixed)).toEqual([]);
  });

  it("returns nothing without points", () => {
    expect(archetypeRegions([])).toEqual([]);
  });
});
