// [tool extract] images + labels -> label_statistics
import type { LabelStatistics, LabelTable } from '../../shared/types.ts';

export function extractLabelStatistics(labels: LabelTable, imageIds: string[]): LabelStatistics {
  const n = labels.labelNames.length;
  const co = Array.from({ length: n }, () => new Array(n).fill(0));
  const perImage = new Map<number, number>();
  for (const id of imageIds) {
    const row = labels.rows[id];
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (!row[i]) continue;
      k++;
      for (let j = 0; j < n; j++) if (row[j]) co[i][j]++;
    }
    perImage.set(k, (perImage.get(k) ?? 0) + 1);
  }
  return {
    imageCount: imageIds.length,
    labelNames: labels.labelNames,
    perLabel: labels.labelNames.map((label, i) => ({ label, count: co[i][i], frequency: imageIds.length ? co[i][i] / imageIds.length : 0 })),
    cooccurrence: co,
    labelsPerImage: [...perImage.entries()].sort((a, b) => a[0] - b[0]).map(([k, images]) => ({ k, images })),
  };
}
