// tool_2 compose: combine the user's labels with other users' data into weighted training_data.
// The individual's own data is weighted more heavily; within own data, recent rows weigh more.
import { FEATURE_NAMES, type FeatureVector } from '../../shared/features.ts';
import type { LabeledRow, OveruseLabel, TrainingData, WeightedRow } from '../../shared/types.ts';

export const OWN_WEIGHT = 4;
export const OTHER_WEIGHT = 1;
export const RECENCY_HALF_LIFE_DAYS = 7;
export const MIN_RECENCY_FACTOR = 0.25;

export function recencyFactor(rowTime: number, now: number): number {
  const ageDays = Math.max(0, now - rowTime) / 86_400_000;
  return Math.max(MIN_RECENCY_FACTOR, Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS));
}

export function composeTrainingData(
  others: LabeledRow[],
  labels: OveruseLabel[],
  now: number,
  version: number,
): TrainingData {
  // One label per (session, source) moment; retrospective labels replace nothing else.
  const own: WeightedRow[] = labels.map((l) => ({
    userId: 'me',
    simTime: l.simTime,
    features: l.features,
    overuse: l.overuse,
    own: true,
    weight: round(OWN_WEIGHT * recencyFactor(l.simTime, now)),
  }));
  const other: WeightedRow[] = others.map((r) => ({ ...r, own: false, weight: OTHER_WEIGHT }));
  const rows = [...own, ...other];
  const { means, stds } = weightedStats(rows);
  return { version, composedAt: now, rows, means, stds, ownCount: own.length, otherCount: other.length };
}

export function weightedStats(rows: WeightedRow[]): { means: FeatureVector; stds: FeatureVector } {
  const means = {} as FeatureVector;
  const stds = {} as FeatureVector;
  const W = rows.reduce((s, r) => s + r.weight, 0) || 1;
  for (const f of FEATURE_NAMES) {
    const m = rows.reduce((s, r) => s + r.weight * r.features[f], 0) / W;
    const v = rows.reduce((s, r) => s + r.weight * (r.features[f] - m) ** 2, 0) / W;
    means[f] = round(m);
    stds[f] = round(Math.max(Math.sqrt(v), 1e-3));
  }
  return { means, stds };
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
