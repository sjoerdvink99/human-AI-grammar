// Process 1, [tool_1 modify]: speech -> voices.
// Deterministic post-processing that imprints the voice config on the rendered speech:
// vocal-size resampling, spectral tilt, and robotic ring-modulation/comb filtering.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { acousticTargets } from './translate.js';
import { AUDIO_DIR } from '../store.js';

export function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV');
  let off = 12, sampleRate = 22050, channels = 1, bits = 16, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(off + 10); sampleRate = buf.readUInt32LE(off + 12); bits = buf.readUInt16LE(off + 22);
    } else if (id === 'data') {
      data = buf.subarray(off + 8, off + 8 + Math.min(size, buf.length - off - 8));
    }
    off += 8 + size + (size % 2);
  }
  if (!data || bits !== 16) throw new Error('unsupported WAV');
  const n = Math.floor(data.length / 2 / channels);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = data.readInt16LE(i * 2 * channels) / 32768;
  return { sampleRate, samples };
}

export function writeWav({ sampleRate, samples }) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

/** Linear-interpolation resampling: factor > 1 raises pitch and formants (shorter output). */
export function resample(x, factor) {
  if (Math.abs(factor - 1) < 1e-3) return x;
  const n = Math.floor(x.length / factor);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i * factor, j = Math.floor(t), f = t - j;
    y[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? 0) * f;
  }
  return y;
}

/** Spectral tilt in [-1, 1]: negative = low-pass (dark), positive = high-frequency emphasis (bright). */
export function tilt(x, amount) {
  const y = new Float32Array(x.length);
  if (amount < 0) {
    const a = 1 - 0.85 * -amount; // one-pole low-pass coefficient
    let s = 0;
    for (let i = 0; i < x.length; i++) { s += a * (x[i] - s); y[i] = s; }
  } else {
    const k = 1.6 * amount;
    for (let i = 0; i < x.length; i++) y[i] = x[i] + k * (x[i] - (x[i - 1] ?? 0));
  }
  return y;
}

/** Robotic quality in [0, 1]: ring modulation mixed with a short metallic comb filter. */
export function robotise(x, sampleRate, amount) {
  if (amount < 0.05) return x;
  const y = new Float32Array(x.length);
  const carrier = 55 + 70 * amount, delay = Math.round(sampleRate / 180);
  for (let i = 0; i < x.length; i++) {
    const ring = x[i] * Math.sin((2 * Math.PI * carrier * i) / sampleRate);
    const comb = x[i] + 0.6 * amount * (x[i - delay] ?? 0);
    y[i] = (1 - 0.6 * amount) * comb + 0.6 * amount * ring;
  }
  return y;
}

export function normalise(x, peak = 0.9) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m < 1e-6) return x;
  const g = peak / m;
  return x.map((v) => v * g);
}

export function processSamples({ sampleRate, samples }, params) {
  const t = acousticTargets(params);
  let x = resample(samples, t.resample);
  x = tilt(x, t.tilt);
  x = robotise(x, sampleRate, t.robot);
  return { sampleRate, samples: normalise(x) };
}

/** The step: speech file + voice config params -> voice file (path relative to AUDIO_DIR). */
export function applyVoiceModification(speechFile, params) {
  const key = crypto.createHash('sha1').update(path.basename(speechFile) + JSON.stringify(params)).digest('hex').slice(0, 16);
  const name = `voice_${key}.wav`;
  const out = path.join(AUDIO_DIR, name);
  if (!fs.existsSync(out)) fs.writeFileSync(out, writeWav(processSamples(readWav(fs.readFileSync(speechFile)), params)));
  return name;
}
