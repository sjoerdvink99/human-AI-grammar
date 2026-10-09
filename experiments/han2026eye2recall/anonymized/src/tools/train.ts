// tool_1 train (r3* -> r4): class-weighted logistic regression on patch features
import type { DetectorModel, PatchFeature } from "../types.ts";
import { FEATURE_NAMES } from "./features.ts";

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function scorePatch(model: DetectorModel, f: number[]): number {
  let z = model.bias;
  for (let j = 0; j < f.length; j++) z += model.weights[j] * ((f[j] - model.mean[j]) / model.std[j]);
  return sigmoid(z);
}

export function trainDetector(samples: PatchFeature[], epochs = 400, lr = 0.5, l2 = 1e-3): DetectorModel {
  const labelled = samples.filter((s) => s.label !== undefined);
  const pos = labelled.filter((s) => s.label === 1).length;
  const neg = labelled.length - pos;
  if (pos === 0) throw new Error("No patches fall inside an annotation. Draw at least one box on an image.");
  if (neg === 0) throw new Error("Every patch is inside an annotation; leave some background unmarked.");
  const d = labelled[0].f.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const s of labelled) s.f.forEach((v, j) => (mean[j] += v / labelled.length));
  for (const s of labelled) s.f.forEach((v, j) => (std[j] += (v - mean[j]) ** 2 / labelled.length));
  for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j]) || 1;
  const X = labelled.map((s) => s.f.map((v, j) => (v - mean[j]) / std[j]));
  const y = labelled.map((s) => s.label as number);
  const wPos = labelled.length / (2 * pos);
  const wNeg = labelled.length / (2 * neg);
  const w = new Array(d).fill(0);
  let b = 0;
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < X.length; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const err = (sigmoid(z) - y[i]) * (y[i] ? wPos : wNeg);
      for (let j = 0; j < d; j++) gw[j] += err * X[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / X.length + l2 * w[j]);
    b -= (lr * gb) / X.length;
  }
  const model: DetectorModel = {
    featureNames: FEATURE_NAMES,
    weights: w,
    bias: b,
    mean,
    std,
    threshold: 0.7,
    trainedOn: { images: new Set(labelled.map((s) => s.imageId)).size, patches: labelled.length, positives: pos },
    metrics: { accuracy: 0, precision: 0, recall: 0 },
  };
  let tp = 0, fp = 0, fn = 0, correct = 0;
  for (const s of labelled) {
    const p = scorePatch(model, s.f) >= model.threshold ? 1 : 0;
    if (p === s.label) correct++;
    if (p === 1 && s.label === 1) tp++;
    if (p === 1 && s.label === 0) fp++;
    if (p === 0 && s.label === 1) fn++;
  }
  model.metrics = {
    accuracy: correct / labelled.length,
    precision: tp + fp ? tp / (tp + fp) : 0,
    recall: tp + fn ? tp / (tp + fn) : 0,
  };
  return model;
}
