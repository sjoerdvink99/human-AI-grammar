import type { StereoAudio, Track, ProgressFn } from '../types';
import { fft, hann, yieldToUi } from './fft';

/**
 * Local stand-in for model_1 decompose: centre-channel soft-mask separation in the STFT domain.
 * Lead vocals are usually panned to the centre and sit in the 120 Hz – 7 kHz band, so the
 * voice mask is (inter-channel coherence)^p × band weight. Instrument = mix × (1 − mask).
 * For mono input, coherence is 1 everywhere and only the band weight separates.
 */
export async function separateCentre(audio: StereoAudio, onProgress?: ProgressFn): Promise<{ voice: Track; instrument: Track }> {
  const { left, right, sampleRate: sr } = audio;
  const N = 2048;
  const H = 512;
  const w = hann(N);
  const len = left.length;
  const voice = new Float32Array(len + N);
  const inst = new Float32Array(len + N);
  const norm = new Float32Array(len + N);
  const lr = new Float64Array(N), li = new Float64Array(N);
  const rr = new Float64Array(N), ri = new Float64Array(N);
  const vr = new Float64Array(N), vi = new Float64Array(N);
  const ir = new Float64Array(N), ii = new Float64Array(N);
  const band = new Float64Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) {
    const f = (k * sr) / N;
    const lo = 1 / (1 + Math.pow(120 / Math.max(f, 1), 4));
    const hi = 1 / (1 + Math.pow(f / 7000, 4));
    band[k] = lo * hi;
  }
  const frames = Math.ceil(len / H);
  for (let fi = 0; fi < frames; fi++) {
    const off = fi * H - N / 2;
    for (let i = 0; i < N; i++) {
      const j = off + i;
      const l = j >= 0 && j < len ? left[j] : 0;
      const r = j >= 0 && j < len ? right[j] : 0;
      lr[i] = l * w[i]; li[i] = 0;
      rr[i] = r * w[i]; ri[i] = 0;
    }
    fft(lr, li);
    fft(rr, ri);
    for (let k = 0; k <= N / 2; k++) {
      const pl = lr[k] * lr[k] + li[k] * li[k];
      const pr = rr[k] * rr[k] + ri[k] * ri[k];
      const cross = Math.max(0, lr[k] * rr[k] + li[k] * ri[k]); // Re(L·R*): in-phase energy
      const coh = pl + pr > 1e-12 ? (2 * cross) / (pl + pr) : 0;
      // coherence is 1 only for identical L/R content (centre-panned, equal level, in phase)
      const mask = Math.pow(coh, 8) * band[k];
      const mr = (lr[k] + rr[k]) / 2, mi = (li[k] + ri[k]) / 2;
      vr[k] = mr * mask; vi[k] = mi * mask;
      ir[k] = mr * (1 - mask); ii[k] = mi * (1 - mask);
      if (k > 0 && k < N / 2) {
        vr[N - k] = vr[k]; vi[N - k] = -vi[k];
        ir[N - k] = ir[k]; ii[N - k] = -ii[k];
      }
    }
    fft(vr, vi, true);
    fft(ir, ii, true);
    for (let i = 0; i < N; i++) {
      const j = off + i;
      if (j < 0 || j >= len) continue;
      voice[j] += (vr[i] / N) * w[i];
      inst[j] += (ir[i] / N) * w[i];
      norm[j] += w[i] * w[i];
    }
    if (fi % 400 === 0) {
      onProgress?.('Separating voice and instruments', fi / frames);
      await yieldToUi();
    }
  }
  const v = new Float32Array(len), ins = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const n = norm[i] > 1e-6 ? norm[i] : 1;
    v[i] = voice[i] / n;
    ins[i] = inst[i] / n;
  }
  return { voice: { samples: v, sampleRate: sr }, instrument: { samples: ins, sampleRate: sr } };
}
