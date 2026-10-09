// [tool translate] classifier + images -> heatmaps (per label class-activation grids)
import type { Heatmaps } from '../../shared/types.ts';
import { forward, P, type ClassifierWeights } from '../ml/classifier.ts';

export function computeHeatmaps(classifierId: string, w: ClassifierWeights, imageIds: string[], patches: (id: string) => Float32Array): Heatmaps {
  const grids: Heatmaps['grids'] = {};
  for (const id of imageIds) {
    const f = forward(w, patches(id));
    grids[id] = Array.from({ length: w.labels }, (_, c) => Array.from(f.evidence.subarray(c * P, (c + 1) * P), (v) => Math.round(v * 1000) / 1000));
  }
  return { classifierId, grids };
}
