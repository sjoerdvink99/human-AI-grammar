// Deterministic acoustic features of recipe_audio per time window.
// model_2 cannot listen to audio through the CLI, so these numbers are its view of the sound.
import type { AudioWindowFeatures, TranscriptChunk } from '../shared/types';

const SR = 16000;
const N = 512;

function fftMag(frame: Float32Array): Float32Array {
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  for (let i = 0; i < N; i++) re[i] = frame[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  // bit reversal
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      }
    }
  }
  const mag = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

export function windowBounds(duration: number, windowSeconds = 10): { start: number; end: number }[] {
  const out = [];
  for (let s = 0; s < duration; s += windowSeconds) out.push({ start: s, end: Math.min(duration, s + windowSeconds) });
  return out;
}

export function computeAudioFeatures(pcm: Float32Array, transcript: TranscriptChunk[], windowSeconds = 10): AudioWindowFeatures[] {
  const duration = pcm.length / SR;
  return windowBounds(duration, windowSeconds).map(({ start, end }, w) => {
    const a = Math.floor(start * SR), b = Math.floor(end * SR);
    let sumSq = 0, zc = 0, centroidSum = 0, flatSum = 0, highSum = 0, frames = 0, onsets = 0;
    let prevEnergy = 0;
    for (let i = a; i + N <= b; i += N) {
      const frame = pcm.subarray(i, i + N);
      let e = 0;
      for (let k = 0; k < N; k++) {
        e += frame[k] * frame[k];
        if (k && (frame[k] >= 0) !== (frame[k - 1] >= 0)) zc++;
      }
      sumSq += e;
      if (prevEnergy > 1e-6 && e > prevEnergy * 4 && e > 1e-3) onsets++;
      prevEnergy = e;
      const mag = fftMag(frame);
      let tot = 0, wsum = 0, logSum = 0, high = 0;
      for (let k = 1; k < mag.length; k++) {
        const p = mag[k] * mag[k] + 1e-12;
        tot += p;
        wsum += p * ((k * SR) / N);
        logSum += Math.log(p);
        if ((k * SR) / N > 4000) high += p;
      }
      const m = mag.length - 1;
      centroidSum += wsum / tot;
      flatSum += Math.exp(logSum / m) / (tot / m);
      highSum += high / tot;
      frames++;
    }
    const samples = Math.max(1, b - a);
    const rms = Math.sqrt(sumSq / samples);
    const f = Math.max(1, frames);
    return {
      window: w,
      start: round(start),
      end: round(end),
      rmsDb: round(20 * Math.log10(rms + 1e-9)),
      zeroCrossingRate: round(zc / samples, 4),
      spectralCentroidHz: Math.round(centroidSum / f),
      spectralFlatness: round(flatSum / f, 3),
      highBandRatio: round(highSum / f, 3),
      onsetsPerSecond: round(onsets / Math.max(1e-3, end - start)),
      hasSpeech: transcript.some((c) => c.start < end && c.end > start),
    };
  });
}

function round(x: number, d = 1) {
  const p = 10 ** d;
  return Math.round(x * p) / p;
}
