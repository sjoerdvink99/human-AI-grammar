// tool_2 = dimensionality reduction.
//   [tool_2 translate]: player_preferences_1 -> preference_projections_1* (2-D positions)
import { UMAP } from 'umap-js';
import { mulberry32, round } from '../util.js';
import { CHANNELS } from './tool1_extract.js';

export function preferenceMatrix(playerPreferences) {
  // Concatenate channel vectors, each scaled so channels weigh equally.
  return playerPreferences.map((p) => CHANNELS.flatMap((c) => p.channels[c].map((v) => v / Math.sqrt(p.channels[c].length))));
}

export function projectPreferences(playerPreferences, { seed = 42 } = {}) {
  const X = preferenceMatrix(playerPreferences);
  const umap = new UMAP({ nComponents: 2, nNeighbors: 12, minDist: 0.15, random: mulberry32(seed) });
  const Y = umap.fit(X);
  return playerPreferences.map((p, i) => ({ id: p.id, x: round(Y[i][0]), y: round(Y[i][1]) }));
}
