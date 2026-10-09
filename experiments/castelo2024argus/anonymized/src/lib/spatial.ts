// Process 6 tool steps: compose spatial layers and match a region selection.
import type { Dataset, Station } from "../../shared/types.ts";
import { computeStats, rowsInRange, type RangeStats, type TimeRange } from "./tools.ts";

export interface Geography {
  districts: { name: string; polygon: [number, number][] }[];
  rivers: { name: string; line: [number, number][] }[];
  roads: { name: string; line: [number, number][] }[];
}

/** r25 base layer */
export interface BaseLayer {
  kind: "base";
  districts: Geography["districts"];
  covered: string[];
}
/** r26* station points */
export interface StationPoint {
  kind: "station";
  station: Station;
  mean: number;
}
/** r27* line features */
export interface FeatureLine {
  kind: "river" | "road";
  name: string;
  line: [number, number][];
}
/** r28 extent of the data */
export interface Extent {
  kind: "extent";
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Layers {
  base: BaseLayer;
  stations: StationPoint[];
  features: FeatureLine[];
  extent: Extent;
}

/** tool compose: r13 -> r25 + r26* + r27* + r28 */
export function composeLayers(ds: Dataset, geo: Geography): Layers {
  const sums = new Map<string, { s: number; n: number }>();
  for (const r of ds.rows) {
    const e = sums.get(r.station) ?? { s: 0, n: 0 };
    e.s += r.value;
    e.n++;
    sums.set(r.station, e);
  }
  const xs = ds.stations.map((s) => s.x);
  const ys = ds.stations.map((s) => s.y);
  return {
    base: { kind: "base", districts: geo.districts, covered: ds.districts },
    stations: ds.stations.map((s) => ({ kind: "station", station: s, mean: (sums.get(s.id)?.s ?? 0) / (sums.get(s.id)?.n ?? 1) })),
    features: [
      ...geo.rivers.map((r) => ({ kind: "river" as const, name: r.name, line: r.line })),
      ...geo.roads.map((r) => ({ kind: "road" as const, name: r.name, line: r.line })),
    ],
    extent: { kind: "extent", x0: Math.min(...xs) - 1, y0: Math.min(...ys) - 1, x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1 },
  };
}

/** r30: selection spatial — rectangle in map km coordinates */
export interface RegionSelection {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** r31: artifact record */
export interface RegionSummary {
  region: RegionSelection;
  stations: { id: string; name: string; district: string; siteType: string; mean: number }[];
  stats: RangeStats | null;
  datasetMean: number;
}

/** tool match: r29 + r30 -> r17_2 (station filter) + r31 */
export function matchRegion(ds: Dataset, layers: Layers, region: RegionSelection, range: TimeRange | null) {
  const inside = layers.stations.filter(
    (p) => p.station.x >= region.x0 && p.station.x <= region.x1 && p.station.y >= region.y0 && p.station.y <= region.y1,
  );
  const ids = new Set(inside.map((p) => p.station.id));
  const all = ds.rows.reduce((s, r) => s + r.value, 0) / ds.rows.length;
  const summary: RegionSummary = {
    region,
    stations: inside.map((p) => ({ id: p.station.id, name: p.station.name, district: p.station.district, siteType: p.station.siteType, mean: p.mean })),
    stats: computeStats(rowsInRange(ds.rows, range, ids)),
    datasetMean: all,
  };
  return { stationFilter: ids, summary };
}
