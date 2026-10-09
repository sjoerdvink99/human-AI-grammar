/** Shared application state, named after design identifiers (version suffix dropped). */
import type { Controls, Weights } from './shared';
import type { Heightmap } from './lib/heightmap';
import type { Region } from './lib/tools';

export interface ImageItem {
  id: string;
  name: string;
  dataUrl: string;
}

export interface AppState {
  trainingSpec: string; // r1
  exampleTerrains: ImageItem[]; // r2*
  exampleSketches: ImageItem[]; // r3*
  weights: Weights | null; // r4
  weightsInfo: { rationale: string; warnings: string[] } | null;
  baseTerrain: Heightmap | null; // r5
  normalizedTerrain: Heightmap | null; // r6
  workingTerrain: Heightmap | null; // r7 (current version)
  workingHistory: Heightmap[]; // earlier r7 rounds (process 3 loop), for undo/compare
  regions: Region[]; // r15*
}

export const DEFAULT_TRAINING_SPEC = `{
  "model": "sketch2terrain-style",
  "pairing": "by_index",
  "parameters": [
    { "name": "ruggedness",      "min": 0, "max": 1, "description": "amount of small-scale roughness" },
    { "name": "ridgeSharpness",  "min": 0, "max": 1, "description": "how narrow and crisp ridge crests are" },
    { "name": "ridgeHeight",     "min": 0, "max": 1, "description": "elevation gained along ridge strokes" },
    { "name": "valleyDepth",     "min": 0, "max": 1, "description": "depth of valley strokes" },
    { "name": "riverIncision",   "min": 0, "max": 1, "description": "how deeply rivers cut the terrain" },
    { "name": "peakProminence",  "min": 0, "max": 1, "description": "height of isolated peaks" },
    { "name": "baseElevation",   "min": 0, "max": 1, "description": "elevation of unsketched areas" },
    { "name": "erosion",         "min": 0, "max": 1, "description": "smoothing / weathering of slopes" }
  ],
  "notes": "Sketch colours: white ridge, black valley, blue river, orange peak on grey."
}`;

export const DEFAULT_CONTROLS: Controls = { strength: 0.8, heightScale: 1, detail: 0.5, seed: 42 };

export const initialState: AppState = {
  trainingSpec: DEFAULT_TRAINING_SPEC,
  exampleTerrains: [],
  exampleSketches: [],
  weights: null,
  weightsInfo: null,
  baseTerrain: null,
  normalizedTerrain: null,
  workingTerrain: null,
  workingHistory: [],
  regions: [],
};

export type SetState = (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;

let counter = 0;
export const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;
