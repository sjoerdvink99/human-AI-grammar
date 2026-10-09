// P2 tool_2 modify: r9_1 (calibrated samples) + r8 → r9_2 (filtered samples).
// 1) outlier rejection: drop samples further than r8.outlierZ robust standard deviations (MAD) from the local median
// 2) smoothing: centred moving average over r8.smoothingWindow samples (trailing at the end of the stream)
import type { R8Params, R9Sample } from '../state';

const NEIGHBOURHOOD = 7;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function rejectOutliers(samples: R9Sample[], z: number): R9Sample[] {
  if (z <= 0 || samples.length < 3) return samples;
  const half = NEIGHBOURHOOD >> 1;
  return samples.filter((s, i) => {
    const win = samples.slice(Math.max(0, i - half), i + half + 1).map((w) => w.value);
    const med = median(win);
    const mad = median(win.map((v) => Math.abs(v - med))) * 1.4826;
    const scale = Math.max(mad, 1); // floor at 1 ppm so flat stretches don't reject everything
    return Math.abs(s.value - med) <= z * scale;
  });
}

export function smooth(samples: R9Sample[], window: number): R9Sample[] {
  const w = Math.max(1, Math.round(window));
  if (w === 1) return samples;
  const half = Math.floor(w / 2);
  return samples.map((s, i) => {
    const lo = Math.max(0, i - half);
    const hi = Math.min(samples.length, i + half + 1);
    let sum = 0;
    for (let k = lo; k < hi; k++) sum += samples[k].value;
    return { ...s, value: sum / (hi - lo) };
  });
}

export function filterSamples(r9_1: R9Sample[], r8: R8Params): R9Sample[] {
  return smooth(rejectOutliers(r9_1, r8.outlierZ), r8.smoothingWindow);
}
