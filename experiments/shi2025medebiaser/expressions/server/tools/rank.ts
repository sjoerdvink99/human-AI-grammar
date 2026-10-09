// [tool rank] predictions + labels + focus_label + ranking_criterion -> ranked_cases
import type { Predictions, RankedCase, RankingCriterion } from '../../shared/types.ts';

export function rankCases(
  predictions: Predictions,
  labelIndex: number,
  criterion: RankingCriterion,
  pool: string[],
  truth: (id: string) => number[],
  limit = 40,
): RankedCase[] {
  const t = predictions.threshold;
  const cases = pool.map((imageId) => {
    const probability = predictions.rows[imageId][labelIndex];
    const y = truth(imageId)[labelIndex];
    const predicted = probability >= t ? 1 : 0;
    const p = Math.min(Math.max(probability, 1e-7), 1 - 1e-7);
    let score: number | null;
    switch (criterion) {
      case 'false_negatives':
        score = y === 1 && predicted === 0 ? 1 - probability : null;
        break;
      case 'false_positives':
        score = y === 0 && predicted === 1 ? probability : null;
        break;
      case 'uncertain':
        score = 1 - Math.abs(probability - t) * 2;
        break;
      case 'highest_loss':
        score = -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
        break;
    }
    return { imageId, split: 'train' as const, truth: y, probability, predicted, score };
  });
  return cases
    .filter((c): c is typeof c & { score: number } => c.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c, i) => ({ ...c, rank: i + 1 }));
}
