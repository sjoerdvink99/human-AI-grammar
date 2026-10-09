import { archetypeKeys, type ArchetypeKey } from "../grammar/archetypes";

export interface LocatedArchetype {
  x: number;
  y: number;
  archetype: ArchetypeKey;
}

export interface RegionCell {
  column: number;
  row: number;
  lift: number;
}

export interface ArchetypeRegion {
  archetype: ArchetypeKey;
  cells: RegionCell[];
  peak: { x: number; y: number; lift: number };
}

export interface RegionOptions {
  resolution: number;
  bandwidth: number;
  minLift: number;
  minMass: number;
}

export const defaultRegionOptions: RegionOptions = { resolution: 40, bandwidth: 0.04, minLift: 1.8, minMass: 5 };

function connected(cells: RegionCell[], seed: RegionCell): RegionCell[] {
  const byPosition = new Map(cells.map((cell) => [`${cell.column},${cell.row}`, cell]));
  const kept = new Map([[`${seed.column},${seed.row}`, seed]]);
  const pending = [seed];
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const [column, row] of [[next.column + 1, next.row], [next.column - 1, next.row], [next.column, next.row + 1], [next.column, next.row - 1]]) {
      const key = `${column},${row}`;
      const neighbour = byPosition.get(key);
      if (!neighbour || kept.has(key)) continue;
      kept.set(key, neighbour);
      pending.push(neighbour);
    }
  }
  return [...kept.values()];
}

export function archetypeRegions(points: LocatedArchetype[], options: RegionOptions = defaultRegionOptions): ArchetypeRegion[] {
  const { resolution, bandwidth, minLift, minMass } = options;
  if (points.length === 0) return [];
  const share = new Map(archetypeKeys.map((key) => [key, points.filter((point) => point.archetype === key).length / points.length]));
  const regions = new Map<ArchetypeKey, { cells: RegionCell[]; peak: { cell: RegionCell; x: number; y: number; lift: number; mass: number } }>();
  const cutoff = (3 * bandwidth) ** 2;

  for (let row = 0; row < resolution; row++) {
    for (let column = 0; column < resolution; column++) {
      const x = (column + 0.5) / resolution;
      const y = (row + 0.5) / resolution;
      let mass = 0;
      const weights = new Map<ArchetypeKey, number>();
      for (const point of points) {
        const distance = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (distance > cutoff) continue;
        const weight = Math.exp(-distance / (2 * bandwidth ** 2));
        mass += weight;
        weights.set(point.archetype, (weights.get(point.archetype) ?? 0) + weight);
      }
      if (mass < minMass) continue;
      const [archetype, lift] = [...weights]
        .map(([key, weight]) => [key, weight / mass / share.get(key)!] as const)
        .reduce((best, candidate) => (candidate[1] > best[1] ? candidate : best));
      if (lift < minLift) continue;
      const cell = { column, row, lift };
      const region = regions.get(archetype) ?? { cells: [], peak: { cell, x, y, lift, mass: 0 } };
      region.cells.push(cell);
      if (lift * Math.sqrt(mass) > region.peak.lift * Math.sqrt(region.peak.mass)) region.peak = { cell, x, y, lift, mass };
      regions.set(archetype, region);
    }
  }

  return archetypeKeys.flatMap((archetype) => {
    const region = regions.get(archetype);
    if (!region) return [];
    const { cell, x, y, lift } = region.peak;
    return [{ archetype, cells: connected(region.cells, cell), peak: { x, y, lift } }];
  });
}
