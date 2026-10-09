// [tool translate] heatmaps (classifier_1) + classifier_2 -> attention_comparisons
import type { AttentionComparison, MaskData } from '../../shared/types.ts';
import { decodeMask, insideFraction, maskToPatchCoverage } from '../../shared/translate.ts';

export function compareAttention(
  items: { imageId: string; kind: 'annotated' | 'test'; mask: MaskData | null }[],
  label: string,
  labelIndex: number,
  before: Record<string, number[][]>,
  after: Record<string, number[][]>,
): AttentionComparison[] {
  return items.map(({ imageId, kind, mask }) => {
    const b = before[imageId][labelIndex];
    const a = after[imageId][labelIndex];
    const cov = mask ? maskToPatchCoverage(decodeMask(mask)) : null;
    return {
      imageId,
      label,
      kind,
      before: b,
      after: a,
      mask,
      insideBefore: cov ? insideFraction(b, cov) : null,
      insideAfter: cov ? insideFraction(a, cov) : null,
    };
  });
}
