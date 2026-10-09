// tool_3 evaluate (r8 + r11 → r12) and tool_4 compose (r12 → r13*). Deterministic audio analysis.
import type { AudioFeatures, SoundSpec, SpecScale, Suggestion } from "../shared/types.ts";
import { SAMPLE_RATE } from "./synth.ts";
import { FFT_SIZE, HOP, stft } from "./spectrogram.ts";

export interface ExtFeatures extends AudioFeatures {
  lowRatio: number;
}

export function extractFeatures(samples: Float32Array): ExtFeatures {
  const frames = stft(samples);
  const binHz = SAMPLE_RATE / FFT_SIZE;
  const frameSec = HOP / SAMPLE_RATE;
  const rmsEnv: number[] = [];
  for (let s = 0; s + FFT_SIZE <= samples.length; s += HOP) {
    let e = 0;
    for (let i = 0; i < FFT_SIZE; i++) e += samples[s + i] * samples[s + i];
    rmsEnv.push(Math.sqrt(e / FFT_SIZE));
  }
  const peakRms = Math.max(...rmsEnv, 1e-9);
  const peakIdx = rmsEnv.indexOf(peakRms);
  const firstAbove = (th: number) => rmsEnv.findIndex((r) => r >= th * peakRms);
  const attackTime = Math.max(0, firstAbove(0.9) - Math.max(0, firstAbove(0.1))) * frameSec;
  let lastAudible = peakIdx;
  for (let i = rmsEnv.length - 1; i >= 0; i--)
    if (rmsEnv[i] >= peakRms * 0.03) {
      lastAudible = i;
      break;
    }
  const tailTime = (lastAudible - peakIdx) * frameSec;
  const body = rmsEnv.slice(peakIdx, Math.max(peakIdx + 1, peakIdx + Math.floor((lastAudible - peakIdx) * 0.6)));
  const sustainRatio = body.reduce((a, b) => a + b, 0) / body.length / peakRms;

  let wSum = 0;
  let cSum = 0;
  let fSum = 0;
  let lowSum = 0;
  let totSum = 0;
  const logCentroids: number[] = [];
  const active: number[] = [];
  frames.forEach((mag, fi) => {
    const w = rmsEnv[fi] ?? 0;
    if (w < peakRms * 0.03) return;
    let num = 0;
    let den = 0;
    let logSum = 0;
    let low = 0;
    let pow = 0;
    for (let b = 1; b < mag.length; b++) {
      const p = mag[b] * mag[b];
      num += b * binHz * mag[b];
      den += mag[b];
      logSum += Math.log(mag[b] + 1e-12);
      if (b * binHz < 400) low += p;
      pow += p;
    }
    if (den <= 0) return;
    const centroid = num / den;
    const arith = mag.reduce((a, m) => a + m, 0) / mag.length;
    const flat = Math.exp(logSum / (mag.length - 1)) / (arith + 1e-12);
    cSum += centroid * w;
    fSum += flat * w;
    lowSum += low;
    totSum += pow;
    wSum += w;
    logCentroids.push(Math.log2(centroid + 1));
    active.push(w);
  });
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const std = (xs: number[]) => {
    const m = mean(xs);
    return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
  };
  // Movement: frame-to-frame variability of brightness and loudness during the audible body.
  const diffs = (xs: number[]) => xs.slice(1).map((x, i) => Math.abs(x - xs[i]));
  const movement = Math.min(1, mean(diffs(logCentroids)) * 3 + (std(active) / (mean(active) + 1e-9)) * 0.15);
  let peak = 0;
  let sq = 0;
  for (const s of samples) {
    peak = Math.max(peak, Math.abs(s));
    sq += s * s;
  }
  return {
    peak,
    rms: Math.sqrt(sq / samples.length),
    attackTime,
    sustainRatio,
    tailTime,
    centroid: wSum ? cSum / wSum : 0,
    flatness: wSum ? fSum / wSum : 0,
    movement,
    lowRatio: totSum ? lowSum / totSum : 0,
  };
}

interface Comparison {
  field: SpecScale;
  label: string;
  /** signed difference, reference minus candidate, in spec units (−1..1) */
  delta: number;
  sentence: string;
}

const fmtS = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);

function compare(cand: ExtFeatures, ref: ExtFeatures): Comparison[] {
  const out: Comparison[] = [];
  const degree = (d: number) => (Math.abs(d) > 0.3 ? "much " : Math.abs(d) > 0.15 ? "noticeably " : "slightly ");

  const bOct = Math.log2((ref.centroid + 1) / (cand.centroid + 1));
  const bD = Math.max(-1, Math.min(1, bOct / 3));
  out.push({
    field: "brightness",
    label: "Brightness",
    delta: bD,
    sentence:
      Math.abs(bD) < 0.05
        ? `Brightness matches (spectral centroid ≈ ${Math.round(cand.centroid)} Hz).`
        : `The reference is ${degree(bD)}${bD > 0 ? "brighter" : "darker"} (spectral centroid ${Math.round(ref.centroid)} Hz vs ${Math.round(cand.centroid)} Hz in your sound).`,
  });

  const wD = Math.max(-1, Math.min(1, (ref.lowRatio - cand.lowRatio) * 1.5));
  out.push({
    field: "warmth",
    label: "Warmth",
    delta: wD,
    sentence:
      Math.abs(wD) < 0.05
        ? `Low-end weight is similar (${Math.round(cand.lowRatio * 100)}% of energy below 400 Hz).`
        : `The reference has ${wD > 0 ? "more" : "less"} low-end body (${Math.round(ref.lowRatio * 100)}% vs ${Math.round(cand.lowRatio * 100)}% of energy below 400 Hz).`,
  });

  const aD = Math.max(-1, Math.min(1, Math.log2((ref.attackTime + 0.04) / (cand.attackTime + 0.04)) / 5));
  out.push({
    field: "attack",
    label: "Attack",
    delta: aD,
    sentence:
      Math.abs(aD) < 0.05
        ? `Attack times are similar (${fmtS(cand.attackTime)}).`
        : `The reference fades in ${aD > 0 ? "more slowly" : "faster"} (attack ${fmtS(ref.attackTime)} vs ${fmtS(cand.attackTime)}).`,
  });

  const rD = Math.max(-1, Math.min(1, Math.log2((ref.tailTime + 0.05) / (cand.tailTime + 0.05)) / 5));
  out.push({
    field: "release",
    label: "Release / tail",
    delta: rD,
    sentence:
      Math.abs(rD) < 0.05
        ? `The sounds ring out for about the same time (${fmtS(cand.tailTime)}).`
        : `The reference rings out ${rD > 0 ? "longer" : "shorter"} (${fmtS(ref.tailTime)} vs ${fmtS(cand.tailTime)} after the peak).`,
  });

  const mD = Math.max(-1, Math.min(1, ref.movement - cand.movement));
  out.push({
    field: "movement",
    label: "Movement",
    delta: mD,
    sentence:
      Math.abs(mD) < 0.05
        ? `Both sounds have a similar amount of movement.`
        : `The reference is ${degree(mD)}${mD > 0 ? "more animated" : "more static"} (movement ${ref.movement.toFixed(2)} vs ${cand.movement.toFixed(2)}).`,
  });

  const nD = Math.max(-1, Math.min(1, (ref.flatness - cand.flatness) * 2));
  out.push({
    field: "noisiness",
    label: "Noisiness",
    delta: nD,
    sentence:
      Math.abs(nD) < 0.05
        ? `Tone/noise balance is similar.`
        : `The reference is ${degree(nD)}${nD > 0 ? "noisier / breathier" : "more tonal"} (spectral flatness ${ref.flatness.toFixed(2)} vs ${cand.flatness.toFixed(2)}).`,
  });
  return out;
}

/** tool_3 evaluate: compare the candidate (r8) to the reference (r11) → r12 evaluation language. */
export function evaluate(cand: ExtFeatures, ref: ExtFeatures): { evaluation: string; comparisons: Comparison[] } {
  const comparisons = compare(cand, ref);
  const sorted = [...comparisons].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const close = comparisons.filter((c) => Math.abs(c.delta) < 0.1).map((c) => c.label.toLowerCase());
  const biggest = sorted.filter((c) => Math.abs(c.delta) >= 0.1).slice(0, 2).map((c) => c.label.toLowerCase());
  const summary =
    biggest.length === 0
      ? "Your sound is already very close to the reference on every measured aspect."
      : `Biggest differences: ${biggest.join(" and ")}.` + (close.length ? ` Already close: ${close.join(", ")}.` : "");
  return { evaluation: [summary, ...sorted.map((c) => c.sentence)].join("\n"), comparisons };
}

/** tool_4 compose: turn the comparisons into suggested spec changes (r13*). */
export function composeSuggestions(spec: SoundSpec, comparisons: Comparison[]): Suggestion[] {
  return comparisons
    .filter((c) => Math.abs(c.delta) >= 0.1)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .map((c) => {
      const current = spec[c.field];
      const suggested = Math.round(Math.max(0, Math.min(1, current + c.delta * 0.8)) * 100) / 100;
      return { field: c.field, current, suggested, reason: c.sentence };
    })
    .filter((s) => Math.abs(s.suggested - s.current) >= 0.03);
}
