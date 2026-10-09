// tool_1 (audio pipeline): WAV encoding, speed change and audio effects.
import type { Effect } from '../shared/types.ts';
import { SAMPLE_RATE } from './synth.ts';

export function encodeWav(samples: Float32Array, sr = SAMPLE_RATE): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

export function decodeWav(buf: Buffer): Float32Array {
  const n = (buf.length - 44) / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(44 + i * 2) / 32768;
  return out;
}

/** WSOLA time-stretch: changes speed while keeping pitch. speed > 1 = faster. */
export function changeSpeed(x: Float32Array, speed: number): Float32Array {
  if (Math.abs(speed - 1) < 1e-3) return x;
  const N = Math.round(0.04 * SAMPLE_RATE); // window
  const Hs = N / 2; // synthesis hop
  const Ha = Hs * speed; // analysis hop
  const tol = Math.round(0.01 * SAMPLE_RATE);
  const outLen = Math.ceil(x.length / speed) + N;
  const y = new Float32Array(outLen);
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  let prevEnd = 0; // natural continuation position of previous frame
  for (let k = 0; k * Hs + N < outLen; k++) {
    const target = Math.round(k * Ha);
    let best = target;
    if (k > 0) {
      let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = target + d;
        if (p < 0 || p + N >= x.length) continue;
        let c = 0;
        for (let i = 0; i < N; i += 4) c += x[p + i] * x[prevEnd + i] || 0;
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    if (best + N >= x.length) break;
    for (let i = 0; i < N; i++) y[k * Hs + i] += x[best + i] * win[i];
    prevEnd = best + Hs;
  }
  return y.subarray(0, Math.ceil(x.length / speed));
}

function comb(x: Float32Array, delay: number, fb: number, mix: number, tailSec = 0): Float32Array {
  const d = Math.max(1, Math.round(delay * SAMPLE_RATE));
  const y = new Float32Array(x.length + Math.round(tailSec * SAMPLE_RATE));
  const buf = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) {
    const xi = i < x.length ? x[i] : 0;
    const del = i >= d ? buf[i - d] : 0;
    buf[i] = xi + del * fb;
    y[i] = xi * (1 - mix) + del * mix;
  }
  return y;
}

export function applyEffect(x: Float32Array, effect: Effect): Float32Array {
  const sr = SAMPLE_RATE;
  switch (effect) {
    case 'none':
      return x;
    case 'robotic': {
      // ring modulation at 60 Hz, mixed with dry
      return x.map((s, i) => 0.4 * s + 0.8 * s * Math.sin((2 * Math.PI * 60 * i) / sr));
    }
    case 'metallic':
      return comb(x, 0.004, 0.75, 0.6, 0.05);
    case 'echo':
      return comb(x, 0.2, 0.4, 0.45, 0.8);
    case 'reverb': {
      const ds = [0.0297, 0.0371, 0.0411, 0.0437];
      const tail = 1.0;
      const wet = new Float32Array(x.length + Math.round(tail * sr));
      for (const d of ds) {
        const c = comb(x, d, 0.78, 1, tail);
        for (let i = 0; i < wet.length; i++) wet[i] += (c[i] ?? 0) / ds.length;
      }
      return wet.map((w, i) => (i < x.length ? x[i] * 0.7 : 0) + w * 0.5);
    }
    case 'chorus': {
      const y = new Float32Array(x.length);
      for (let i = 0; i < x.length; i++) {
        const d = (0.015 + 0.004 * Math.sin((2 * Math.PI * 0.8 * i) / sr)) * sr;
        const j = i - d;
        const j0 = Math.floor(j);
        const fr = j - j0;
        const del = j0 >= 0 ? x[j0] * (1 - fr) + (x[j0 + 1] ?? 0) * fr : 0;
        y[i] = 0.7 * x[i] + 0.6 * del;
      }
      return y;
    }
    case 'telephone': {
      // band-pass ~300–3400 Hz plus soft saturation
      const y = new Float32Array(x.length);
      let hp = 0, prevX = 0, lp = 0;
      const aHp = 1 / (1 + 2 * Math.PI * 300 / sr);
      const aLp = (2 * Math.PI * 3400 / sr) / (1 + 2 * Math.PI * 3400 / sr);
      for (let i = 0; i < x.length; i++) {
        hp = aHp * (hp + x[i] - prevX);
        prevX = x[i];
        lp = lp + aLp * (hp - lp);
        y[i] = Math.tanh(lp * 3) * 0.8;
      }
      return y;
    }
  }
}

export function normalize(x: Float32Array, peakTarget = 0.85): Float32Array {
  let peak = 1e-9;
  for (const s of x) peak = Math.max(peak, Math.abs(s));
  return x.map((s) => (s / peak) * peakTarget);
}

/** tool_1 modify: speech_1 → voices_1 (speed change and effect). */
export function applySpeedAndEffect(speech: Float32Array, speed: number, effect: Effect): Float32Array {
  return normalize(applyEffect(changeSpeed(speech, speed), effect));
}
