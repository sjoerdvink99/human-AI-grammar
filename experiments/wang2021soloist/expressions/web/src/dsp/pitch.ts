import type { PitchFrame } from '../types';
import { fft } from './fft';

/** Per-frame pitch candidates computed deterministically (YIN on FFT autocorrelation). */
export interface CandidateFrame {
  t: number;
  db: number;
  c: [number, number][]; // [Hz, confidence]
}

const FMIN = 70;
const FMAX = 1100;

function nextPow2(n: number) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Compute YIN pitch candidates for samples[from..to) every `hop` seconds.
 * Times are returned as `t0 + offset`.
 */
export function pitchCandidates(
  samples: Float32Array,
  sr: number,
  from: number,
  to: number,
  hop: number,
  t0: number,
): CandidateFrame[] {
  const maxTau = Math.ceil(sr / FMIN);
  const minTau = Math.floor(sr / FMAX);
  const W = Math.round(sr * 0.03);
  const L = W + maxTau;
  const nfft = nextPow2(L + W);
  const ar = new Float64Array(nfft), ai = new Float64Array(nfft);
  const xr = new Float64Array(nfft), xi = new Float64Array(nfft);
  const d = new Float64Array(maxTau + 1);
  const cm = new Float64Array(maxTau + 1);
  const sq = new Float64Array(L + 1);
  const out: CandidateFrame[] = [];
  const hopS = Math.max(1, Math.round(hop * sr));
  for (let start = from; start + L <= to; start += hopS) {
    ar.fill(0); ai.fill(0); xr.fill(0); xi.fill(0);
    let energy = 0;
    sq[0] = 0;
    for (let i = 0; i < L; i++) {
      const v = samples[start + i] || 0;
      xr[i] = v;
      if (i < W) { ar[i] = v; energy += v * v; }
      sq[i + 1] = sq[i] + v * v;
    }
    const db = 10 * Math.log10(energy / W + 1e-12);
    const t = t0 + (start - from + W / 2) / sr;
    if (db < -70) { out.push({ t, db, c: [] }); continue; }
    fft(ar, ai);
    fft(xr, xi);
    // R = IFFT(conj(A) * X)
    for (let k = 0; k < nfft; k++) {
      const re = ar[k] * xr[k] + ai[k] * xi[k];
      const im = ar[k] * xi[k] - ai[k] * xr[k];
      xr[k] = re; xi[k] = im;
    }
    fft(xr, xi, true);
    for (let tau = 0; tau <= maxTau; tau++) {
      const r = xr[tau] / nfft;
      d[tau] = sq[W] + (sq[tau + W] - sq[tau]) - 2 * r;
    }
    cm[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      run += d[tau];
      cm[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    const cands: [number, number][] = [];
    for (let tau = Math.max(2, minTau); tau < maxTau; tau++) {
      if (cm[tau] < cm[tau - 1] && cm[tau] <= cm[tau + 1] && cm[tau] < 0.5) {
        const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1];
        const den = a - 2 * b + c;
        const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
        const tt = tau + Math.max(-1, Math.min(1, shift));
        cands.push([sr / tt, Math.max(0, Math.min(1, 1 - b))]);
      }
    }
    cands.sort((p, q) => q[1] - p[1]);
    out.push({ t, db, c: cands.slice(0, 3) });
  }
  return out;
}

/**
 * Local pitch tracker (fallback provider for model_2 extract):
 * Viterbi over candidates plus an unvoiced state, favouring smooth contours.
 */
export function trackPitch(frames: CandidateFrame[]): PitchFrame[] {
  if (frames.length === 0) return [];
  const maxDb = Math.max(...frames.map((f) => f.db));
  const gate = Math.max(-60, maxDb - 35);
  type S = { hz: number; conf: number; cost: number; back: number };
  const layers: S[][] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const quiet = f.db < gate;
    const states: S[] = [{ hz: 0, conf: 0, cost: quiet ? 0 : 0.55, back: -1 }];
    if (!quiet) for (const [hz, conf] of f.c) states.push({ hz, conf, cost: 1 - conf, back: -1 });
    if (i > 0) {
      for (const s of states) {
        let best = Infinity;
        let arg = 0;
        layers[i - 1].forEach((p, j) => {
          let tr: number;
          if (s.hz === 0 && p.hz === 0) tr = 0;
          else if (s.hz === 0 || p.hz === 0) tr = 0.2;
          else tr = Math.min(0.8, 0.05 * Math.abs(12 * Math.log2(s.hz / p.hz)));
          const c = p.cost + tr;
          if (c < best) { best = c; arg = j; }
        });
        s.cost += best;
        s.back = arg;
      }
    }
    layers.push(states);
  }
  const last = layers[layers.length - 1];
  let k = last.reduce((bi, s, i) => (s.cost < last[bi].cost ? i : bi), 0);
  const res: PitchFrame[] = new Array(frames.length);
  for (let i = frames.length - 1; i >= 0; i--) {
    const s = layers[i][k];
    res[i] = { t: frames[i].t, f0: s.hz, conf: s.conf };
    k = s.back;
  }
  return res;
}
