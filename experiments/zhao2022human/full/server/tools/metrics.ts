// tool_4: model performance analysis, concept scoring/selection, TCAV, confusion matrices.
import type { ModelMetrics } from "../types.ts";

export function confusionMatrix(gt: string[], pred: string[], classes: string[]): number[][] {
  const m = classes.map(() => classes.map(() => 0));
  gt.forEach((g, i) => {
    const r = classes.indexOf(g), c = classes.indexOf(pred[i]);
    if (r >= 0 && c >= 0) m[r][c]++;
  });
  return m;
}

/** [tool_4 evaluate] (process 2): class-level statistics of the task model. */
export function computeModelMetrics(gt: string[], pred: string[], classes: string[]): ModelMetrics {
  const confusion = confusionMatrix(gt, pred, classes);
  const rows = classes.map((cls, k) => {
    const support = confusion[k].reduce((a, b) => a + b, 0);
    const predicted = confusion.reduce((a, r) => a + r[k], 0);
    const correct = confusion[k][k];
    return { cls, support, correct, predicted, recall: support ? correct / support : 0, precision: predicted ? correct / predicted : 0 };
  });
  const total = gt.length;
  const correct = rows.reduce((a, r) => a + r.correct, 0);
  return { classes, rows, accuracy: total ? correct / total : 0, confusion };
}

/** [tool_4 evaluate] (process 6): cell-wise difference other − base. */
export function differenceMatrix(base: number[][], other: number[][]): number[][] {
  return base.map((row, i) => row.map((v, j) => other[i][j] - v));
}

/** [tool_4 select] (process 5): the highest-confidence patches for a concept. */
export function selectConceptPatches(scores: Record<string, number>, threshold = 0.5, maxCount = 40): string[] {
  return Object.entries(scores)
    .filter(([, s]) => s >= threshold)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map(([id]) => id);
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** model_2 evaluate: forward pass of the trained concept extractor. */
export function applyExtractor(weights: number[], bias: number, x: number[]): number {
  let z = bias;
  for (let i = 0; i < weights.length; i++) z += weights[i] * (x[i] ?? 0);
  return sigmoid(z);
}

/**
 * TCAV with a differentiable surrogate of the task model's head.
 * The task model (an LLM) exposes no gradients, so a softmax regression is fitted from
 * image-level activations (mean of patch embeddings) to the task model's predictions.
 * For softmax, ∂log p_k/∂a = W_k − Σ_j p_j W_j, which varies per input.
 * TCAV_k = fraction of images predicted as k whose directional derivative along the
 * concept activation vector (the concept extractor's weight vector) is positive.
 */
export function tcavScores(
  activations: number[][],
  predicted: string[],
  classes: string[],
  cav: number[],
): { cls: string; score: number; n: number }[] {
  const K = classes.length, D = cav.length, N = activations.length;
  const W = classes.map(() => new Array(D).fill(0));
  const b = new Array(K).fill(0);
  const y = predicted.map((p) => classes.indexOf(p));
  const probs = (x: number[]) => {
    const z = W.map((w, k) => w.reduce((s, wi, i) => s + wi * x[i], b[k]));
    const m = Math.max(...z);
    const e = z.map((v) => Math.exp(v - m));
    const s = e.reduce((a, v) => a + v, 0);
    return e.map((v) => v / s);
  };
  const lr = 0.5, l2 = 1e-3;
  for (let epoch = 0; epoch < 400; epoch++) {
    const gW = W.map(() => new Array(D).fill(0));
    const gb = new Array(K).fill(0);
    for (let n = 0; n < N; n++) {
      if (y[n] < 0) continue;
      const p = probs(activations[n]);
      for (let k = 0; k < K; k++) {
        const g = p[k] - (k === y[n] ? 1 : 0);
        gb[k] += g;
        for (let i = 0; i < D; i++) gW[k][i] += g * activations[n][i];
      }
    }
    for (let k = 0; k < K; k++) {
      b[k] -= (lr * gb[k]) / N;
      for (let i = 0; i < D; i++) W[k][i] -= lr * (gW[k][i] / N + l2 * W[k][i]);
    }
  }
  return classes.map((cls, k) => {
    let pos = 0, n = 0;
    for (let j = 0; j < N; j++) {
      if (y[j] !== k) continue;
      const p = probs(activations[j]);
      let dd = 0;
      for (let i = 0; i < D; i++) {
        let grad = W[k][i];
        for (let m = 0; m < K; m++) grad -= p[m] * W[m][i];
        dd += grad * cav[i];
      }
      n++;
      if (dd > 0) pos++;
    }
    return { cls, score: n ? pos / n : 0, n };
  });
}
