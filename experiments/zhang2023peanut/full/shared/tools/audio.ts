// Deterministic audio analysis used by tool decompose to describe each audio_clip.
import type { AudioFeatures } from '../types.js';

/** In-place iterative radix-2 FFT. re/im length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
    }
  }
}

export const FFT_SIZE = 512;
export const HOP = 160;

/** Magnitude spectrogram: columns of FFT_SIZE/2 bins. */
export function spectrogram(samples: Float32Array): Float64Array[] {
  const cols: Float64Array[] = [];
  const win = new Float64Array(FFT_SIZE).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
  for (let start = 0; start + FFT_SIZE <= samples.length; start += HOP) {
    const re = new Float64Array(FFT_SIZE);
    const im = new Float64Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE; i++) re[i] = samples[start + i] * win[i];
    fft(re, im);
    const mag = new Float64Array(FFT_SIZE / 2);
    for (let k = 0; k < FFT_SIZE / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    cols.push(mag);
  }
  return cols;
}

export function rms(samples: Float32Array): number {
  let s = 0;
  for (const v of samples) s += v * v;
  return samples.length ? Math.sqrt(s / samples.length) : 0;
}

export function audioFeatures(samples: Float32Array, sampleRate: number, prevSegmentRms: number, segmentRms: number): AudioFeatures {
  const r = rms(samples);
  let zc = 0;
  for (let i = 1; i < samples.length; i++) if ((samples[i - 1] >= 0) !== (samples[i] >= 0)) zc++;
  const cols = spectrogram(samples);
  const binHz = sampleRate / FFT_SIZE;
  let total = 0, low = 0, mid = 0, high = 0, weighted = 0;
  for (const c of cols) {
    for (let k = 1; k < c.length; k++) {
      const e = c[k] * c[k];
      const hz = k * binHz;
      total += e;
      weighted += e * hz;
      if (hz < 500) low += e;
      else if (hz < 4000) mid += e;
      else high += e;
    }
  }
  const t = total || 1;
  return {
    rms: +Math.min(1, r * 3).toFixed(4),
    zcr: +(zc / Math.max(1, samples.length)).toFixed(4),
    centroidHz: Math.round(weighted / t),
    bands: { low: +(low / t).toFixed(3), mid: +(mid / t).toFixed(3), high: +(high / t).toFixed(3) },
    pitchHz: pitch(samples, sampleRate),
    onset: +Math.min(1, Math.max(0, (segmentRms - prevSegmentRms) / (prevSegmentRms + 0.02))).toFixed(3),
  };
}

/** Autocorrelation fundamental between 60 and 1000 Hz, null when not clearly periodic. */
export function pitch(samples: Float32Array, sampleRate: number): number | null {
  const n = Math.min(samples.length, 2048);
  const off = Math.max(0, Math.floor((samples.length - n) / 2));
  const x = samples.subarray(off, off + n);
  let energy = 0;
  for (const v of x) energy += v * v;
  if (energy < 1e-4) return null;
  const minLag = Math.floor(sampleRate / 1000);
  const maxLag = Math.min(n - 1, Math.floor(sampleRate / 60));
  const ac = (lag: number) => {
    let c = 0;
    for (let i = 0; i + lag < n; i++) c += x[i] * x[i + lag];
    return c / energy;
  };
  // Skip the main lobe around lag 0 (smooth, low-passed signals stay correlated at short lags).
  let lag = minLag;
  while (lag <= maxLag && ac(lag) > 0) lag++;
  let bestLag = 0;
  let best = 0;
  for (; lag <= maxLag; lag++) {
    const c = ac(lag);
    if (c > best) { best = c; bestLag = lag; }
  }
  return best > 0.5 && bestLag ? Math.round(sampleRate / bestLag) : null;
}
