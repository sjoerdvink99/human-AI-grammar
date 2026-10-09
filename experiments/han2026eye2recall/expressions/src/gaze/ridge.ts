// tool_1 train: calibration_samples_1* → gaze_mapping_1.
// Standardized linear ridge regression, one model for x and one for y.

import type { CalibrationSample, GazeMapping, GazeSource, Point } from '../types';

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / piv;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

function fit(X: number[][], y: number[], lambda: number): number[] {
  // X already standardized; append bias column (not regularized).
  const d = X[0].length + 1;
  const A = Array.from({ length: d }, () => new Array(d).fill(0));
  const b = new Array(d).fill(0);
  for (let i = 0; i < X.length; i++) {
    const row = [...X[i], 1];
    for (let j = 0; j < d; j++) {
      b[j] += row[j] * y[i];
      for (let k = 0; k < d; k++) A[j][k] += row[j] * row[k];
    }
  }
  for (let j = 0; j < d - 1; j++) A[j][j] += lambda * X.length;
  return solve(A, b);
}

function standardize(features: number[], mean: number[], std: number[]): number[] {
  return features.map((v, i) => (v - mean[i]) / std[i]);
}

export function trainGazeMapping(samples: CalibrationSample[], source: GazeSource, lambda = 1e-3): GazeMapping {
  if (samples.length < 6) throw new Error('not enough calibration samples');
  const d = samples[0].features.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const s of samples) s.features.forEach((v, i) => (mean[i] += v / samples.length));
  for (const s of samples) s.features.forEach((v, i) => (std[i] += (v - mean[i]) ** 2 / samples.length));
  for (let i = 0; i < d; i++) std[i] = Math.sqrt(std[i]) || 1;
  const X = samples.map((s) => standardize(s.features, mean, std));
  const weightsX = fit(X, samples.map((s) => s.target.x), lambda);
  const weightsY = fit(X, samples.map((s) => s.target.y), lambda);
  const mapping: GazeMapping = {
    source,
    mean,
    std,
    weightsX,
    weightsY,
    lambda,
    trainingError: 0,
    sampleCount: samples.length,
    trainedAt: new Date().toISOString(),
  };
  let err = 0;
  for (const s of samples) {
    const p = predictGaze(mapping, s.features);
    err += Math.hypot(p.x - s.target.x, p.y - s.target.y);
  }
  mapping.trainingError = err / samples.length;
  return mapping;
}

/** Apply gaze_mapping_1 to one feature vector → viewport-normalized point. */
export function predictGaze(m: GazeMapping, features: number[]): Point {
  const z = [...standardize(features, m.mean, m.std), 1];
  const dot = (w: number[]) => w.reduce((acc, wi, i) => acc + wi * z[i], 0);
  return { x: dot(m.weightsX), y: dot(m.weightsY) };
}
