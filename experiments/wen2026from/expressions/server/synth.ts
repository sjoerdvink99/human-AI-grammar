// Procedural ambient renderer used inside the model_6 provider adapter (see generateSoundscape).
// Turns a SoundRecipe into a 16-bit stereo WAV. Pure TypeScript, no native dependencies.
import type { SoundRecipe } from '../shared/types.ts';

export const SAMPLE_RATE = 22050;
type Layer = SoundRecipe['layers'][number];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Rng = () => number;

function white(n: number, rnd: Rng) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rnd() * 2 - 1;
  return out;
}

function pink(n: number, rnd: Rng) {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

function brown(n: number, rnd: Rng) {
  const out = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = (last + 0.02 * (rnd() * 2 - 1)) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/** RBJ biquad, in place. cutoff may vary per sample through a function. */
function biquad(buf: Float32Array, type: 'lp' | 'hp' | 'bp', freq: (i: number) => number, q = 0.707) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  for (let i = 0; i < buf.length; i++) {
    if (i % 32 === 0) {
      const f = Math.min(Math.max(freq(i), 20), SAMPLE_RATE * 0.45);
      const w0 = (2 * Math.PI * f) / SAMPLE_RATE;
      const cos = Math.cos(w0);
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      if (type === 'lp') {
        b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
      } else if (type === 'hp') {
        b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
      } else {
        b0 = alpha; b1 = 0; b2 = -alpha;
      }
      b0 /= a0; b1 /= a0; b2 /= a0;
      a1 = (-2 * cos) / a0; a2 = (1 - alpha) / a0;
    }
    const x0 = buf[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    buf[i] = y0;
  }
  return buf;
}

/** Smooth random 0..1 signal changing at roughly `hz`. */
function smoothRandom(n: number, hz: number, rnd: Rng) {
  const out = new Float32Array(n);
  const step = Math.max(1, Math.floor(SAMPLE_RATE / hz));
  let a = rnd(), b = rnd();
  for (let i = 0; i < n; i++) {
    const k = i % step;
    if (k === 0 && i > 0) { a = b; b = rnd(); }
    const t = k / step;
    const s = t * t * (3 - 2 * t);
    out[i] = a + (b - a) * s;
  }
  return out;
}

function addTone(out: Float32Array, start: number, dur: number, f0: number, f1: number, amp: number, decay: number) {
  const n = Math.floor(dur * SAMPLE_RATE);
  let phase = 0;
  for (let k = 0; k < n && start + k < out.length; k++) {
    const t = k / n;
    const f = f0 + (f1 - f0) * t;
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const env = Math.min(1, k / (0.005 * SAMPLE_RATE)) * Math.exp(-decay * (k / SAMPLE_RATE));
    out[start + k] += Math.sin(phase) * amp * env;
  }
}

function renderLayer(layer: Layer, n: number, rnd: Rng): Float32Array {
  const { brightness: br, rate, pitch_hz: pitch } = layer;
  const sec = n / SAMPLE_RATE;
  switch (layer.type) {
    case 'wind': {
      const buf = pink(n, rnd);
      const gust = smoothRandom(n, 0.1 + rate * 0.6, rnd);
      biquad(buf, 'bp', (i) => 250 + br * 1200 + gust[i] * (400 + br * 1500), 0.8);
      for (let i = 0; i < n; i++) buf[i] *= 1.8 * (0.25 + 0.75 * gust[i]);
      return buf;
    }
    case 'rain': {
      const buf = white(n, rnd);
      biquad(buf, 'hp', () => 600);
      biquad(buf, 'lp', () => 2500 + br * 6000);
      for (let i = 0; i < n; i++) buf[i] *= 0.35;
      const drops = Math.floor(sec * (15 + rate * 120));
      for (let d = 0; d < drops; d++) {
        const f = 1800 + rnd() * 3000;
        addTone(buf, Math.floor(rnd() * n), 0.03, f, f * 0.7, 0.05 + rnd() * 0.1, 120);
      }
      return buf;
    }
    case 'waves': {
      const buf = pink(n, rnd);
      biquad(buf, 'lp', () => 350 + br * 1800);
      const period = 11 - rate * 6;
      const jitter = smoothRandom(n, 0.05, rnd);
      for (let i = 0; i < n; i++) {
        const ph = (i / SAMPLE_RATE / period + jitter[i] * 0.3) % 1;
        const swell = Math.pow(Math.sin(Math.PI * ph), 3);
        buf[i] *= 2.2 * (0.15 + 0.85 * swell);
      }
      return buf;
    }
    case 'stream': {
      const buf = white(n, rnd);
      const bubble = smoothRandom(n, 8 + rate * 25, rnd);
      biquad(buf, 'bp', (i) => 500 + br * 1500 + bubble[i] * 1200, 2.5);
      for (let i = 0; i < n; i++) buf[i] *= 1.4 * (0.4 + 0.6 * bubble[i]);
      return buf;
    }
    case 'fire': {
      const buf = brown(n, rnd);
      biquad(buf, 'lp', () => 250 + br * 300);
      for (let i = 0; i < n; i++) buf[i] *= 0.8;
      const crackles = Math.floor(sec * (4 + rate * 30));
      for (let c = 0; c < crackles; c++) {
        const at = Math.floor(rnd() * n);
        const len = Math.floor(SAMPLE_RATE * (0.002 + rnd() * 0.01));
        const amp = 0.2 + rnd() * 0.5;
        for (let k = 0; k < len && at + k < n; k++) buf[at + k] += (rnd() * 2 - 1) * amp * (1 - k / len);
      }
      return buf;
    }
    case 'birds': {
      const buf = new Float32Array(n);
      let t = rnd() * 2;
      const base = Math.max(pitch, 1200);
      while (t < sec - 1) {
        const notes = 2 + Math.floor(rnd() * 5);
        const f = base * (0.8 + rnd() * 0.8);
        let at = t;
        for (let k = 0; k < notes; k++) {
          const d = 0.05 + rnd() * 0.1;
          const up = rnd() > 0.5;
          addTone(buf, Math.floor(at * SAMPLE_RATE), d, up ? f : f * 1.4, up ? f * 1.4 : f, 0.25, 8);
          at += d + 0.03 + rnd() * 0.05;
        }
        t += (6 - rate * 5) * (0.5 + rnd());
      }
      return buf;
    }
    case 'crickets': {
      const buf = new Float32Array(n);
      const f = Math.max(pitch, 1000) * 2.5;
      const burst = 0.6 + (1 - rate) * 0.8;
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const inBurst = t % burst < 0.25 ? 1 : 0;
        const pulse = Math.sin(2 * Math.PI * 30 * t) > 0.3 ? 1 : 0;
        buf[i] = Math.sin(2 * Math.PI * f * t) * inBurst * pulse * 0.15;
      }
      biquad(buf, 'lp', () => 3000 + br * 5000);
      return buf;
    }
    case 'chimes': {
      const buf = new Float32Array(n);
      const scale = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2];
      let t = rnd() * 2;
      while (t < sec - 2) {
        const f = pitch * scale[Math.floor(rnd() * scale.length)];
        const at = Math.floor(t * SAMPLE_RATE);
        addTone(buf, at, 4, f, f, 0.25, 1.2);
        addTone(buf, at, 3, f * 2.76, f * 2.76, 0.08 * (0.5 + br), 2);
        addTone(buf, at, 2, f * 5.4, f * 5.4, 0.03 * (0.5 + br), 3);
        t += (8 - rate * 6) * (0.5 + rnd());
      }
      return buf;
    }
    case 'drone': {
      const buf = new Float32Array(n);
      const partials = [
        [1, 0.5], [1.003, 0.35], [1.5, 0.25 * (0.4 + br)], [2, 0.15 * (0.3 + br)], [3, 0.05 * br],
      ];
      const lfo = smoothRandom(n, 0.05 + rate * 0.2, rnd);
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        let s = 0;
        for (const [m, a] of partials) s += Math.sin(2 * Math.PI * pitch * m * t) * a;
        buf[i] = s * (0.5 + 0.5 * lfo[i]) * 0.6;
      }
      return buf;
    }
    case 'rumble': {
      const buf = brown(n, rnd);
      biquad(buf, 'lp', () => 80 + br * 150);
      for (let i = 0; i < n; i++) buf[i] *= 1.5;
      return buf;
    }
  }
}

function rms(buf: Float32Array) {
  let s = 0;
  for (let i = 0; i < buf.length; i += 7) s += buf[i] * buf[i];
  return Math.sqrt(s / (buf.length / 7)) || 1;
}

export function renderSoundscape(recipe: SoundRecipe, durationSeconds: number): Buffer {
  const n = Math.floor(durationSeconds * SAMPLE_RATE);
  const rnd = mulberry32(hash(JSON.stringify(recipe)));
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (const layer of recipe.layers) {
    const mono = renderLayer(layer, n, rnd);
    const norm = (0.2 / rms(mono)) * layer.gain; // loudness-match layers, then apply gain
    const angle = ((layer.pan + 1) / 4) * Math.PI;
    const gl = Math.cos(angle) * norm;
    const gr = Math.sin(angle) * norm;
    for (let i = 0; i < n; i++) {
      L[i] += mono[i] * gl;
      R[i] += mono[i] * gr;
    }
  }
  let peak = 1e-6;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.85 / peak;
  const data = Buffer.alloc(44 + n * 4);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + n * 4, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(SAMPLE_RATE, 24);
  data.writeUInt32LE(SAMPLE_RATE * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
  }
  return data;
}
