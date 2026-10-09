// Process 6: tool evaluate — perceptual metrics of a colormap on a sample field.
import { deltaE2000, inGamut, labToRgb, rgbToLab, type Lab, type RGB } from '../color/convert';
import { CVD_TYPES, simulateCvd } from '../color/cvd';
import { sampleCurve } from '../color/curve';
import { rng } from './random';
import type { Colormap, Curve, PerceptualMetrics, SampleField, Settings } from '../types';

export const METRIC_SAMPLES = 64;

function downsample(colors: RGB[], n: number): RGB[] {
  return Array.from({ length: n }, (_, i) => colors[Math.round((i / (n - 1)) * (colors.length - 1))]);
}

function pathLength(labs: Lab[]): number {
  let s = 0;
  for (let i = 1; i < labs.length; i++) s += deltaE2000(labs[i - 1], labs[i]);
  return s;
}

export function uniformityOf(steps: number[]): number {
  const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
  if (mean === 0) return 0;
  const sd = Math.sqrt(steps.reduce((a, b) => a + (b - mean) ** 2, 0) / steps.length);
  return Math.max(0, 1 - sd / mean);
}

function monotonicFraction(L: number[], sign: number): number {
  let good = 0;
  let total = 0;
  for (let i = 1; i < L.length; i++) {
    const d = L[i] - L[i - 1];
    if (Math.abs(d) < 0.05) continue;
    total++;
    if (Math.sign(d) === sign) good++;
  }
  return total === 0 ? 1 : good / total;
}

export function lightnessMonotonicity(settings: Settings, L: number[]): number {
  if (settings.kind === 'sequential') {
    return monotonicFraction(L, Math.sign(L[L.length - 1] - L[0]) || 1);
  }
  const mid = Math.floor(L.length / 2);
  const left = L.slice(0, mid + 1);
  const right = L.slice(mid);
  return (
    (monotonicFraction(left, Math.sign(left[left.length - 1] - left[0]) || 1) +
      monotonicFraction(right, Math.sign(right[right.length - 1] - right[0]) || 1)) /
    2
  );
}

/** Lightweight score metrics used both by evaluation and by candidate generation. */
export function coreMetrics(settings: Settings, colors: RGB[]) {
  const rgbs = downsample(colors, METRIC_SAMPLES);
  const labs = rgbs.map(rgbToLab);
  const stepDeltaE = labs.slice(1).map((l, i) => deltaE2000(labs[i], l));
  const normal = stepDeltaE.reduce((a, b) => a + b, 0);
  const cvd = Object.fromEntries(
    CVD_TYPES.map((t) => [t, pathLength(rgbs.map((c) => rgbToLab(simulateCvd(c, t))))]),
  ) as Record<'protan' | 'deutan' | 'tritan', number>;
  const lightness = labs.map((l) => l[0]);
  return {
    stepDeltaE,
    lightness,
    uniformity: uniformityOf(stepDeltaE),
    discriminativePower: normal,
    lightnessMonotonicity: lightnessMonotonicity(settings, lightness),
    cvdPathLength: { normal, ...cvd },
    cvdMinRetention: normal === 0 ? 0 : Math.min(...CVD_TYPES.map((t) => cvd[t] / normal)),
  };
}

function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
}

/** Correlation between data differences and perceived colour differences on random pixel pairs. */
export function fieldFaithfulness(colormap: Colormap, field: SampleField, pairs = 1500): number {
  const r = rng(12345);
  const labs = colormap.colors.map(rgbToLab);
  const lookup = (v: number) => labs[Math.round(Math.min(1, Math.max(0, v)) * (labs.length - 1))];
  const dv: number[] = [];
  const de: number[] = [];
  const n = field.values.length;
  for (let k = 0; k < pairs; k++) {
    const v1 = field.values[Math.floor(r() * n)];
    const v2 = field.values[Math.floor(r() * n)];
    dv.push(Math.abs(v1 - v2));
    de.push(deltaE2000(lookup(v1), lookup(v2)));
  }
  return pearson(dv, de);
}

export function evaluate(
  settings: Settings,
  curve: Curve,
  colormap: Colormap,
  field: SampleField,
): PerceptualMetrics {
  const core = coreMetrics(settings, colormap.colors);
  const raw = sampleCurve(curve, 256);
  return {
    ...core,
    fieldFaithfulness: fieldFaithfulness(colormap, field),
    outOfGamutFraction: raw.filter((l) => !inGamut(l)).length / raw.length,
  };
}

export { labToRgb };
