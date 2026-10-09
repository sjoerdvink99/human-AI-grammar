// [tool translate] approved_heatmaps -> accepted_masks, and mask -> attention target conversion
import { GRID, IMAGE_SIZE, type MaskData } from '../../shared/types.ts';
import { decodeMask, encodeMask, gridToPixels, maskToPatchCoverage } from '../../shared/translate.ts';
import type { AttentionTarget } from '../ml/classifier.ts';

export const HEATMAP_MASK_THRESHOLD = 0.5; // pixels with ≥ 50% of the image's peak positive evidence

export function heatmapToMask(grid: number[]): Uint8Array {
  const px = gridToPixels(grid);
  let max = 0;
  for (const v of px) max = Math.max(max, v);
  const mask = new Uint8Array(IMAGE_SIZE * IMAGE_SIZE);
  if (max <= 0) return mask;
  for (let i = 0; i < px.length; i++) mask[i] = px[i] >= HEATMAP_MASK_THRESHOLD * max ? 1 : 0;
  return mask;
}

export function heatmapsToMasks(approved: { imageId: string; label: string; grid: number[] }[]) {
  return approved.map((a) => ({ imageId: a.imageId, label: a.label, mask: encodeMask(heatmapToMask(a.grid)) }));
}

export function masksToTargets(masks: { imageId: string; labelIndex: number; mask: MaskData }[]): Map<string, AttentionTarget[]> {
  const out = new Map<string, AttentionTarget[]>();
  for (const m of masks) {
    const coverage = maskToPatchCoverage(decodeMask(m.mask));
    if (coverage.length !== GRID * GRID) continue;
    const list = out.get(m.imageId) ?? [];
    list.push({ label: m.labelIndex, coverage });
    out.set(m.imageId, list);
  }
  return out;
}
