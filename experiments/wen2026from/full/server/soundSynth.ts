// Deterministic renderer for model_6's synthesis recipe: SynthRecipe -> seamless looping WAV.
import type { SynthLayer, SynthRecipe } from "../shared/types.ts";

export const SAMPLE_RATE = 22050;
export const LOOP_SECONDS = 24;
const FADE_SECONDS = 2;

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Clamp every parameter into a safe range: validation of generative output. */
export function sanitizeRecipe(r: SynthRecipe): SynthRecipe {
  const layers: SynthLayer[] = [];
  for (const l of (r.layers || []).slice(0, 8)) {
    const gain = clamp(l.gain, 0, 1);
    switch (l.kind) {
      case "noise":
        layers.push({ kind: "noise", colour: ["white", "pink", "brown"].includes(l.colour) ? l.colour : "pink", gain,
          lowpass_hz: clamp(l.lowpass_hz, 80, 10000), swell_rate_hz: clamp(l.swell_rate_hz, 0, 2), swell_depth: clamp(l.swell_depth, 0, 1) });
        break;
      case "drone":
        layers.push({ kind: "drone", freqs_hz: (l.freqs_hz || []).slice(0, 6).map((f) => clamp(f, 30, 2000)), gain,
          waveform: l.waveform === "triangle" ? "triangle" : "sine", vibrato_hz: clamp(l.vibrato_hz, 0, 8) });
        break;
      case "chirps":
        layers.push({ kind: "chirps", gain, base_hz: clamp(l.base_hz, 300, 8000), spread_hz: clamp(l.spread_hz, 0, 4000),
          per_minute: clamp(l.per_minute, 0, 120), chirp_ms: clamp(l.chirp_ms, 20, 600) });
        break;
      case "drops":
        layers.push({ kind: "drops", gain, base_hz: clamp(l.base_hz, 200, 4000), per_minute: clamp(l.per_minute, 0, 600) });
        break;
      case "chimes":
        layers.push({ kind: "chimes", gain, notes_hz: (l.notes_hz || []).slice(0, 8).map((f) => clamp(f, 100, 4000)),
          per_minute: clamp(l.per_minute, 0, 60), decay_s: clamp(l.decay_s, 0.2, 8) });
        break;
    }
  }
  return { title: String(r.title || "Soundscape").slice(0, 120), layers };
}

function renderLayer(layer: SynthLayer, out: Float32Array, seed: number) {
  const n = out.length;
  const sr = SAMPLE_RATE;
  const rand = rng(seed);
  const TAU = Math.PI * 2;

  if (layer.kind === "noise") {
    let b0 = 0, b1 = 0, b2 = 0, brown = 0, lp = 0;
    const a = 1 - Math.exp((-TAU * layer.lowpass_hz) / sr);
    for (let i = 0; i < n; i++) {
      const w = rand() * 2 - 1;
      let v: number;
      if (layer.colour === "white") v = w * 0.5;
      else if (layer.colour === "pink") {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        v = (b0 + b1 + b2 + w * 0.1848) * 0.12;
      } else {
        brown = (brown + 0.02 * w) / 1.02;
        v = brown * 3.0;
      }
      lp += a * (v - lp);
      const t = i / sr;
      const swell = 1 - layer.swell_depth * 0.5 * (1 + Math.sin(TAU * layer.swell_rate_hz * t + seed));
      out[i] += lp * swell * layer.gain;
    }
  } else if (layer.kind === "drone") {
    const phases = layer.freqs_hz.map(() => rand() * TAU);
    const norm = 1 / Math.max(1, layer.freqs_hz.length);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let v = 0;
      layer.freqs_hz.forEach((f, k) => {
        const ff = f * (1 + 0.003 * Math.sin(TAU * layer.vibrato_hz * t + k));
        const ph = TAU * ff * t + phases[k];
        v += layer.waveform === "sine" ? Math.sin(ph) : (2 / Math.PI) * Math.asin(Math.sin(ph));
      });
      const breathe = 0.75 + 0.25 * Math.sin(TAU * 0.05 * t + seed);
      out[i] += v * norm * breathe * layer.gain * 0.5;
    }
  } else if (layer.kind === "chirps") {
    const events = Math.round((layer.per_minute * n) / sr / 60);
    for (let e = 0; e < events; e++) {
      const start = Math.floor(rand() * n);
      const f0 = layer.base_hz + (rand() - 0.5) * layer.spread_hz;
      const repeats = 1 + Math.floor(rand() * 3);
      const len = Math.floor((layer.chirp_ms / 1000) * sr);
      const amp = 0.5 + 0.5 * rand();
      let phase = 0;
      for (let r = 0; r < repeats; r++) {
        const s0 = start + r * Math.floor(len * 1.4);
        for (let j = 0; j < len; j++) {
          const idx = s0 + j;
          if (idx >= n) break;
          const p = j / len;
          const f = f0 * (1 + 0.35 * Math.sin(Math.PI * p)) * (1 + 0.04 * Math.sin(TAU * 30 * p));
          phase += (TAU * f) / sr;
          out[idx] += Math.sin(phase) * Math.sin(Math.PI * p) ** 2 * amp * layer.gain * 0.35;
        }
      }
    }
  } else if (layer.kind === "drops") {
    const events = Math.round((layer.per_minute * n) / sr / 60);
    const len = Math.floor(0.06 * sr);
    for (let e = 0; e < events; e++) {
      const start = Math.floor(rand() * n);
      const f0 = layer.base_hz * (0.7 + 0.6 * rand());
      const amp = 0.3 + 0.7 * rand();
      let phase = 0;
      for (let j = 0; j < len && start + j < n; j++) {
        const p = j / len;
        phase += (TAU * f0 * (1 + 1.5 * p)) / sr;
        out[start + j] += Math.sin(phase) * Math.exp(-6 * p) * amp * layer.gain * 0.3;
      }
    }
  } else if (layer.kind === "chimes" && layer.notes_hz.length) {
    const events = Math.round((layer.per_minute * n) / sr / 60);
    const len = Math.floor(layer.decay_s * sr);
    for (let e = 0; e < events; e++) {
      const start = Math.floor(rand() * n);
      const f = layer.notes_hz[Math.floor(rand() * layer.notes_hz.length)];
      const amp = 0.4 + 0.6 * rand();
      for (let j = 0; j < len && start + j < n; j++) {
        const t = j / sr;
        const env = Math.exp((-5 * t) / layer.decay_s) * Math.min(1, j / 40);
        out[start + j] += (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2.76 * t)) * env * amp * layer.gain * 0.25;
      }
    }
  }
}

/** Render a recipe into a seamless loop (crossfaded tail into head). */
export function renderRecipe(recipe: SynthRecipe, seed = 7): Float32Array {
  const loopN = LOOP_SECONDS * SAMPLE_RATE;
  const fadeN = FADE_SECONDS * SAMPLE_RATE;
  const raw = new Float32Array(loopN + fadeN);
  recipe.layers.forEach((l, k) => renderLayer(l, raw, seed * 101 + k * 7919));
  const out = new Float32Array(loopN);
  for (let i = 0; i < loopN; i++) out[i] = raw[i];
  for (let i = 0; i < fadeN; i++) {
    const g = i / fadeN;
    out[i] = raw[i] * g + raw[loopN + i] * (1 - g);
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) {
    const k = 0.8 / peak;
    for (let i = 0; i < loopN; i++) out[i] *= k;
  }
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  return buf;
}
