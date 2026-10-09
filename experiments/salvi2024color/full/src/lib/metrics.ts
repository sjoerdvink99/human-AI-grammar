// P6 [tool evaluate]: perceptual metrics of a curve.
import type { Curve, Lab, LightnessProfile, Metrics } from '../types';
import { clipToGamut, deltaE2000, labToRgb, rgbToLab, simulateCvd, type CvdType } from './color';
import { curveLabs, sampleLabs } from './colormap';

const N = 101; // one sample per 1% of the scale

export function evaluate(curve: Curve, profile: LightnessProfile = 'free'): Metrics {
  const labs = curveLabs(curve);
  const samples: Lab[] = [];
  const t: number[] = [];
  for (let i = 0; i < N; i++) {
    t.push(i / (N - 1));
    samples.push(clipToGamut(sampleLabs(labs, i / (N - 1))));
  }
  const lightness = samples.map((s) => s[0]);
  const chroma = samples.map((s) => Math.hypot(s[1], s[2]));
  const speed: number[] = [0];
  for (let i = 1; i < N; i++) speed.push(deltaE2000(samples[i - 1], samples[i]));
  const steps = speed.slice(1);
  const totalLength = steps.reduce((a, b) => a + b, 0);
  const mean = totalLength / steps.length;
  const sd = Math.sqrt(steps.reduce((a, v) => a + (v - mean) ** 2, 0) / steps.length);
  speed[0] = speed[1];

  // direction expected at step i: from the lightness profile, or the overall trend when free
  const trend = Math.sign(lightness[N - 1] - lightness[0]) || 1;
  const dir = (i: number) =>
    profile === 'increasing' ? 1 : profile === 'decreasing' ? -1 : profile === 'diverging' ? (i < N / 2 ? 1 : -1) : trend;
  let mono = 0;
  for (let i = 1; i < N; i++) if ((lightness[i] - lightness[i - 1]) * dir(i) >= -0.05) mono++;

  let curv = 0;
  for (let i = 1; i < labs.length - 1; i++)
    curv += Math.hypot(...([0, 1, 2].map((d) => labs[i - 1][d] - 2 * labs[i][d] + labs[i + 1][d]) as [number, number, number]));
  curv /= Math.max(1, labs.length - 2);

  const cvdLength = { protan: 0, deutan: 0, tritan: 0 };
  let minStepCvd = Infinity;
  for (const type of ['protan', 'deutan', 'tritan'] as CvdType[]) {
    const sim = samples.map((s) => rgbToLab(simulateCvd(labToRgb(s), type)));
    for (let i = 1; i < N; i++) {
      const d = deltaE2000(sim[i - 1], sim[i]);
      cvdLength[type] += d;
      minStepCvd = Math.min(minStepCvd, d);
    }
  }

  return {
    t,
    lightness,
    chroma,
    speed,
    totalLength,
    uniformityCV: sd / Math.max(mean, 1e-9),
    lightnessMonotonicity: mono / (N - 1),
    lightnessRange: Math.max(...lightness) - Math.min(...lightness),
    smoothness: curv,
    cvdLength,
    minStepCvd,
  };
}
