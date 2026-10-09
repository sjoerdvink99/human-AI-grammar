import { lfLabel } from './lf';
import { applyAll } from './match';
import type { HumanLabel, LabelingFunction, LabelModelWeights, Prediction, Row } from './types';

function softmax(z: number[]): number[] {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / s);
}

interface Encoded {
  /** for each row, the (lf index, class index) pairs that fire */
  fired: Array<Array<[number, number]>>;
  lfClass: number[];
}

function encode(lfs: LabelingFunction[], rows: Row[], labels: string[]): Encoded {
  const lfClass = lfs.map((lf) => labels.indexOf(lfLabel(lf.code) ?? ''));
  const firings = applyAll(lfs, rows);
  const fired = firings.map((fs) => fs.filter((f) => lfClass[f.lfIndex] >= 0).map((f) => [f.lfIndex, lfClass[f.lfIndex]] as [number, number]));
  return { fired, lfClass };
}

function logits(w: LabelModelWeights, fired: Array<[number, number]>): number[] {
  const z = [...w.bias];
  for (const [j, c] of fired) z[c] += w.lfWeights[j];
  return z;
}

export const TRAIN_PARAMS = { iterations: 400, learningRate: 0.3, l2: 0.05, priorWeight: 1 };

/**
 * model_1 train: selected LFs (r6 / r10 / r19) + human labels (r3) + dataset (r1) → weights (r7 / r11 / r20).
 * A discriminative label model: each LF has a learned weight added to the logit of the class it votes for,
 * plus a per-class bias. Weights are regularised toward 1 so that with few labels it behaves like
 * weighted voting, and learn to down-weight unreliable LFs as more rows are labelled.
 */
export function trainLabelModel(lfs: LabelingFunction[], rows: Row[], humanLabels: HumanLabel[], labels: string[]): LabelModelWeights {
  const { fired } = encode(lfs, rows, labels);
  const idx = new Map(rows.map((r, i) => [r.id, i]));
  const train = humanLabels
    .map((h) => ({ i: idx.get(h.rowId), y: labels.indexOf(h.label) }))
    .filter((t): t is { i: number; y: number } => t.i !== undefined && t.y >= 0);
  const w: LabelModelWeights = {
    labels: [...labels],
    lfIds: lfs.map((l) => l.id),
    lfWeights: lfs.map(() => TRAIN_PARAMS.priorWeight),
    bias: labels.map(() => 0),
    trainedOn: train.length,
  };
  if (!train.length || !labels.length) return w;
  const { iterations, learningRate, l2, priorWeight } = TRAIN_PARAMS;
  for (let it = 0; it < iterations; it++) {
    const gW = lfs.map(() => 0);
    const gB = labels.map(() => 0);
    for (const { i, y } of train) {
      const p = softmax(logits(w, fired[i]));
      for (let c = 0; c < labels.length; c++) gB[c] += p[c] - (c === y ? 1 : 0);
      for (const [j, c] of fired[i]) gW[j] += p[c] - (c === y ? 1 : 0);
    }
    const n = train.length;
    for (let j = 0; j < lfs.length; j++) w.lfWeights[j] -= learningRate * (gW[j] / n + l2 * (w.lfWeights[j] - priorWeight));
    for (let c = 0; c < labels.length; c++) w.bias[c] -= learningRate * (gB[c] / n + l2 * w.bias[c]);
  }
  return w;
}

/** model_1 assign: weights + LFs + dataset → predictions (r8 / r12 / r21). */
export function predict(w: LabelModelWeights, lfs: LabelingFunction[], rows: Row[]): Prediction[] {
  const { fired } = encode(lfs, rows, w.labels);
  // map LF order to the weight order (they normally match)
  const pos = new Map(w.lfIds.map((id, k) => [id, k]));
  return rows.map((row, i) => {
    const mapped = fired[i]
      .map(([j, c]) => [pos.get(lfs[j].id), c] as [number | undefined, number])
      .filter((f): f is [number, number] => f[0] !== undefined);
    const probs = w.labels.length ? softmax(logits(w, mapped)) : [];
    let best = 0;
    probs.forEach((p, c) => { if (p > probs[best]) best = c; });
    return {
      rowId: row.id,
      label: w.labels[best] ?? '',
      confidence: probs[best] ?? 0,
      probs,
      abstain: mapped.length === 0,
    };
  });
}

/** Accuracy of predictions on human-labelled rows (shown in the round history). */
export function labeledAccuracy(preds: Prediction[], humanLabels: HumanLabel[]): number | null {
  const p = new Map(preds.map((x) => [x.rowId, x]));
  let n = 0, ok = 0;
  for (const h of humanLabels) {
    const x = p.get(h.rowId);
    if (!x || x.abstain) continue;
    n++;
    if (x.label === h.label) ok++;
  }
  return n ? ok / n : null;
}
