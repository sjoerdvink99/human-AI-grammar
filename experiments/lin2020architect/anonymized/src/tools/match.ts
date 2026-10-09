// tool_2: the catalog matcher.
//   [tool_2 match] r4 footprints + r5 style label -> r6 candidates
import type { Asset, Footprint, Layout, Style } from '../types';
import { findFreeSpot } from './geometry';

export interface Candidate { asset: Asset; fits: boolean; missing: boolean; score: number }

export function matchCandidates(footprints: Footprint[], layout: Layout, style: Style, catalog: Asset[]): Candidate[] {
  const present = new Set(footprints.map((f) => f.category));
  return catalog
    .filter((a) => a.style === style)
    .map((asset) => {
      const fits = !!(findFreeSpot(asset, 0, layout, footprints) || findFreeSpot(asset, 90, layout, footprints));
      const missing = !present.has(asset.category);
      return { asset, fits, missing, score: (fits ? 2 : 0) + (missing ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.asset.name.localeCompare(b.asset.name));
}
