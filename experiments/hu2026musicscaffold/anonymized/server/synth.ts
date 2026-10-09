// tool_2 translate (part 1): render a SynthPatch (r7) to audio (r8). Deterministic offline synthesis.
import type { Patch } from "../shared/patch.ts";

export const SAMPLE_RATE = 44100;
const MAX_SECONDS = 9;

function adsr(t: number, gateOff: number, a: number, d: number, s: number, r: number): number {
  let level: number;
  const sustainPhase = (tt: number) => (tt < a ? tt / a : tt < a + d ? 1 - (1 - s) * ((tt - a) / d) : s);
  if (t < gateOff) level = sustainPhase(t);
  else {
    const atOff = sustainPhase(gateOff);
    const rt = t - gateOff;
    level = rt >= r ? 0 : atOff * Math.pow(1 - rt / r, 2);
  }
  return level;
}

function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

function osc(wave: string, phase: number, dt: number): number {
  switch (wave) {
    case "sine":
      return Math.sin(2 * Math.PI * phase);
    case "triangle":
      return 1 - 4 * Math.abs(phase - 0.5);
    case "square": {
      let v = phase < 0.5 ? 1 : -1;
      v += polyBlep(phase, dt);
      v -= polyBlep((phase + 0.5) % 1, dt);
      return v;
    }
    default: {
      let v = 2 * phase - 1;
      v -= polyBlep(phase, dt);
      return v;
    }
  }
}

function lfoWave(wave: string, phase: number): number {
  if (wave === "square") return phase < 0.5 ? 1 : -1;
  if (wave === "triangle") return 1 - 4 * Math.abs(phase - 0.5);
  return Math.sin(2 * Math.PI * phase);
}

// Deterministic PRNG so renders are reproducible.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function renderPatch(patch: Patch): Float32Array {
  const v = patch.values;
  const n = (s: string, p: string) => Number(v[s][p]);
  const str = (s: string, p: string) => String(v[s][p]);

  const midi = n("note", "pitch");
  const baseFreq = 440 * Math.pow(2, (midi - 69) / 12);
  const gateOff = n("note", "length");
  const ampRelease = n("amp", "release");
  const tail = Math.max(n("fx", "reverb") * 2.5, n("fx", "delay") > 0 ? n("fx", "delaytime") * 4 : 0);
  const seconds = Math.min(MAX_SECONDS, gateOff + ampRelease + tail + 0.1);
  const len = Math.ceil(seconds * SAMPLE_RATE);
  const out = new Float32Array(len);

  const oscs = ["osc1", "osc2"].map((s) => ({
    wave: str(s, "wave"),
    ratio: Math.pow(2, n(s, "octave") + n(s, "detune") / 1200),
    level: n(s, "level"),
    phase: s === "osc2" ? 0.25 : 0,
  }));
  const noiseLevel = n("noise", "level");
  const rand = mulberry32(1234);

  const fType = str("filter", "type");
  const keytrack = n("filter", "keytrack");
  const baseCutoff = n("filter", "cutoff") * Math.pow(baseFreq / 261.63, keytrack);
  const res = n("filter", "resonance");
  const envAmt = n("filter", "envamount");
  const lfoTarget = str("lfo", "target");
  const lfoRate = n("lfo", "rate");
  const lfoDepth = n("lfo", "depth");
  const lfoShape = str("lfo", "wave");
  const drive = n("fx", "drive");

  // Cytomic SVF state
  let ic1 = 0;
  let ic2 = 0;
  let g = 0;
  let k = 2;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  const k0 = 2 - 2 * res;

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const lfo = lfoTarget === "none" ? 0 : lfoWave(lfoShape, (t * lfoRate) % 1) * lfoDepth;
    const pitchMod = lfoTarget === "pitch" ? Math.pow(2, (lfo * 7) / 12) : 1;

    if ((i & 31) === 0) {
      const fenv = adsr(t, gateOff, n("fenv", "attack"), n("fenv", "decay"), n("fenv", "sustain"), n("fenv", "release"));
      let fc = baseCutoff * Math.pow(2, envAmt * 6 * fenv);
      if (lfoTarget === "cutoff") fc *= Math.pow(2, lfo * 4);
      fc = Math.min(Math.max(fc, 20), SAMPLE_RATE * 0.45);
      g = Math.tan((Math.PI * fc) / SAMPLE_RATE);
      k = k0;
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }

    let x = 0;
    for (const o of oscs) {
      if (o.level <= 0) continue;
      const f = baseFreq * o.ratio * pitchMod;
      const dt = f / SAMPLE_RATE;
      x += o.level * osc(o.wave, o.phase, dt);
      o.phase += dt;
      if (o.phase >= 1) o.phase -= Math.floor(o.phase);
    }
    if (noiseLevel > 0) x += noiseLevel * (rand() * 2 - 1);

    // filter
    const v3 = x - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    let y = fType === "highpass" ? x - k * v1 - v2 : fType === "bandpass" ? v1 : v2;

    let amp = adsr(t, gateOff, n("amp", "attack"), n("amp", "decay"), n("amp", "sustain"), ampRelease);
    if (lfoTarget === "amp") amp *= 1 - lfoDepth * (0.5 + 0.5 * (lfo / (lfoDepth || 1)));
    y *= amp;
    if (drive > 0) {
      const d = 1 + drive * 9;
      y = Math.tanh(y * d) / Math.tanh(d);
    }
    out[i] = y;
  }

  applyDelay(out, n("fx", "delay"), n("fx", "delaytime"));
  applyReverb(out, n("fx", "reverb"));
  normalize(out);
  return out;
}

function applyDelay(buf: Float32Array, mix: number, time: number) {
  if (mix <= 0) return;
  const d = Math.floor(time * SAMPLE_RATE);
  const line = new Float32Array(d);
  let idx = 0;
  for (let i = 0; i < buf.length; i++) {
    const delayed = line[idx];
    line[idx] = buf[i] + delayed * 0.45;
    idx = (idx + 1) % d;
    buf[i] += delayed * mix;
  }
}

function applyReverb(buf: Float32Array, mix: number) {
  if (mix <= 0) return;
  const combs = [1116, 1188, 1277, 1356].map((len) => ({ line: new Float32Array(len), idx: 0, store: 0 }));
  const allp = [556, 441].map((len) => ({ line: new Float32Array(len), idx: 0 }));
  const feedback = 0.84;
  const damp = 0.25;
  for (let i = 0; i < buf.length; i++) {
    const input = buf[i] * 0.25;
    let acc = 0;
    for (const c of combs) {
      const o = c.line[c.idx];
      c.store = o * (1 - damp) + c.store * damp;
      c.line[c.idx] = input + c.store * feedback;
      c.idx = (c.idx + 1) % c.line.length;
      acc += o;
    }
    for (const a of allp) {
      const b = a.line[a.idx];
      a.line[a.idx] = acc + b * 0.5;
      a.idx = (a.idx + 1) % a.line.length;
      acc = b - acc;
    }
    buf[i] = buf[i] * (1 - mix * 0.5) + acc * mix;
  }
}

function normalize(buf: Float32Array) {
  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak < 1e-6) return;
  const gain = 0.89 / peak;
  for (let i = 0; i < buf.length; i++) buf[i] *= gain;
  // short fade-out to avoid clicks
  const fade = Math.min(buf.length, 441);
  for (let i = 0; i < fade; i++) buf[buf.length - 1 - i] *= i / fade;
}

export function encodeWav(samples: Float32Array): Buffer {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}
