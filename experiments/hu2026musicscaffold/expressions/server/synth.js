// tool_2 translate (audio half): deterministic synthesizer that renders an
// MSK score to a 16-bit mono WAV buffer.
import { parseMsk, totalBeats } from './msk.js';

export const SAMPLE_RATE = 22050;
const MAX_SECONDS = 150;

const freq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function osc(wave, phase) {
  const x = phase - Math.floor(phase);
  switch (wave) {
    case 'sine': return Math.sin(2 * Math.PI * x);
    case 'square': return x < 0.5 ? 0.6 : -0.6;
    case 'sawtooth': return (2 * x - 1) * 0.6;
    default: return 1 - 4 * Math.abs(x - 0.5); // triangle
  }
}

// Deterministic noise so the same score always renders the same audio.
function makeNoise(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; };
}

export function renderSamples(src) {
  const score = typeof src === 'string' ? parseMsk(src) : src;
  const spb = 60 / score.meta.tempo;
  const seconds = Math.min(MAX_SECONDS, totalBeats(score) * spb + 1);
  const n = Math.ceil(seconds * SAMPLE_RATE);
  const buf = new Float32Array(n);
  const noise = makeNoise(7);

  for (const tr of score.tracks) {
    for (const e of tr.events) {
      const t0 = Math.floor(e.start * spb * SAMPLE_RATE);
      if (t0 >= n) continue;
      if (e.drum) {
        const len = Math.floor((e.drum === 'k' ? 0.3 : e.drum === 's' ? 0.2 : 0.06) * SAMPLE_RATE);
        let ph = 0;
        let prev = 0;
        for (let i = 0; i < len && t0 + i < n; i++) {
          const t = i / SAMPLE_RATE;
          let v;
          if (e.drum === 'k') {
            const f = 50 + 110 * Math.exp(-t * 30);
            ph += f / SAMPLE_RATE;
            v = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 12);
          } else if (e.drum === 's') {
            ph += 190 / SAMPLE_RATE;
            v = (0.6 * noise() + 0.4 * Math.sin(2 * Math.PI * ph)) * Math.exp(-t * 22);
          } else {
            const w = noise();
            v = (w - prev) * 0.5 * Math.exp(-t * 60); // crude high-pass
            prev = w;
          }
          buf[t0 + i] += v * tr.vel * 0.8;
        }
        continue;
      }
      const durS = e.dur * spb;
      const rel = 0.08;
      const len = Math.floor((durS + rel) * SAMPLE_RATE);
      const amp = (tr.vel * 0.35) / Math.sqrt(e.pitches.length || 1);
      for (const p of e.pitches) {
        const f = freq(p);
        for (let i = 0; i < len && t0 + i < n; i++) {
          const t = i / SAMPLE_RATE;
          const att = Math.min(1, t / 0.01);
          const dec = 0.7 + 0.3 * Math.exp(-t * 6);
          const release = t > durS ? Math.max(0, 1 - (t - durS) / rel) : 1;
          buf[t0 + i] += osc(tr.wave, f * t) * amp * att * dec * release;
        }
      }
    }
  }
  // normalize
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
  if (peak > 0.95) for (let i = 0; i < n; i++) buf[i] *= 0.95 / peak;
  return buf;
}

export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const dataLen = samples.length * 2;
  const b = Buffer.alloc(44 + dataLen);
  b.write('RIFF', 0); b.writeUInt32LE(36 + dataLen, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  return b;
}

export function decodeWav(buf) {
  const sampleRate = buf.readUInt32LE(24);
  const dataLen = buf.readUInt32LE(40);
  const out = new Float32Array(dataLen / 2);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(44 + i * 2) / 32767;
  return { sampleRate, samples: out };
}

export function renderWav(src) {
  return encodeWav(renderSamples(src));
}
