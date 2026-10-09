// Deterministic audio helpers: instrument synthesis, WAV encode/decode, pitch tracking.
export const SR = 22050;

const TIMBRES = {
  piano:   { partials: [[1, 1], [2, 0.5], [3, 0.3], [4, 0.15], [5, 0.1]], attack: 0.005, decay: 1.2, sustain: 0, release: 0.15, vibrato: 0 },
  marimba: { partials: [[1, 1], [4, 0.35], [10, 0.08]], attack: 0.003, decay: 0.45, sustain: 0, release: 0.05, vibrato: 0 },
  flute:   { partials: [[1, 1], [2, 0.2], [3, 0.06]], attack: 0.06, decay: 0, sustain: 1, release: 0.08, vibrato: 0.004, breath: 0.02 },
  strings: { partials: [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, 0.7 / n]), attack: 0.15, decay: 0, sustain: 1, release: 0.2, vibrato: 0.005 },
  bell:    { partials: [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]], attack: 0.002, decay: 2.0, sustain: 0, release: 0.3, vibrato: 0 },
  synth:   { partials: [1, 3, 5, 7, 9].map(n => [n, 0.8 / n]), attack: 0.01, decay: 0, sustain: 1, release: 0.05, vibrato: 0.002 },
};

export const midiToHz = m => 440 * Math.pow(2, (m - 69) / 12);

/** Add one note into buf (Float32Array) at sample offset. */
export function addNote(buf, instrument, freq, startSec, durSec, gain = 0.3) {
  const t = TIMBRES[instrument] || TIMBRES.piano;
  const start = Math.floor(startSec * SR);
  const len = Math.floor((durSec + t.release) * SR);
  let noiseSeed = 12345 + start;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const s = i / SR;
    let env;
    if (s < t.attack) env = s / t.attack;
    else if (t.sustain) env = 1;
    else env = Math.exp(-(s - t.attack) / (t.decay / 3));
    if (s > durSec) env *= Math.max(0, 1 - (s - durSec) / t.release);
    const vib = t.vibrato ? 1 + t.vibrato * Math.sin(2 * Math.PI * 5.5 * s) : 1;
    let v = 0;
    for (const [mult, amp] of t.partials) {
      const f = freq * mult * vib;
      if (f < SR / 2) v += amp * Math.sin(2 * Math.PI * f * s);
    }
    if (t.breath) { noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff; v += t.breath * (noiseSeed / 0x7fffffff - 0.5); }
    buf[start + i] += gain * env * v;
  }
}

/** Render a validated score (melody + bass) to float PCM with the selected instrument. */
export function renderScore(score, instrument, tempo) {
  const spb = 60 / tempo;
  const total = (beats => beats)(Math.max(...['melody', 'bass'].map(k => score[k].reduce((a, e) => a + e.beats, 0))));
  const buf = new Float32Array(Math.ceil((total * spb + 2.5) * SR));
  for (const [k, gain] of [['melody', 0.3], ['bass', 0.18]]) {
    let beat = 0;
    for (const ev of score[k]) {
      if (ev.midi !== null) addNote(buf, instrument, midiToHz(ev.midi), beat * spb, ev.beats * spb * 0.95, gain);
      beat += ev.beats;
    }
  }
  return buf;
}

export function normalize(buf, peak = 0.89) {
  let m = 0;
  for (const v of buf) m = Math.max(m, Math.abs(v));
  const out = new Float32Array(buf.length);
  const g = m > 0 ? peak / m : 1;
  for (let i = 0; i < buf.length; i++) out[i] = buf[i] * g;
  return out;
}

export function fade(buf, inSec = 0.02, outSec = 0.8) {
  const a = Math.floor(inSec * SR), b = Math.floor(outSec * SR);
  for (let i = 0; i < a && i < buf.length; i++) buf[i] *= i / a;
  for (let i = 0; i < b && i < buf.length; i++) buf[buf.length - 1 - i] *= i / b;
  return buf;
}

export function encodeWav(buf, sr = SR) {
  const out = Buffer.alloc(44 + buf.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + buf.length * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sr, 24); out.writeUInt32LE(sr * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(buf.length * 2, 40);
  for (let i = 0; i < buf.length; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i])) * 32767), 44 + i * 2);
  return out;
}

/** Decode PCM16 / float32 WAV (any channels, any rate) to mono Float32 at SR. */
export function decodeWav(b) {
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = b.subarray(p + 8, Math.min(b.length, p + 8 + size));
    p += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV missing fmt or data');
  const bps = fmt.bits / 8, frames = Math.floor(data.length / (bps * fmt.ch));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const o = (i * fmt.ch + c) * bps;
      s += fmt.format === 3 ? data.readFloatLE(o) : fmt.bits === 16 ? data.readInt16LE(o) / 32768 : (data[o] - 128) / 128;
    }
    mono[i] = s / fmt.ch;
  }
  if (fmt.sr === SR) return mono;
  const ratio = fmt.sr / SR, out = new Float32Array(Math.floor(frames / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio, j = Math.floor(x), f = x - j;
    out[i] = mono[j] * (1 - f) + (mono[j + 1] ?? mono[j]) * f;
  }
  return out;
}

/** Autocorrelation pitch tracker. Returns per-frame frequency (0 = unvoiced) with hop in seconds. */
export function trackPitch(buf, frame = 1024, hop = 256) {
  const minLag = Math.floor(SR / 1000), maxLag = Math.floor(SR / 70);
  const freqs = [];
  for (let s = 0; s + frame + maxLag < buf.length; s += hop) {
    let rms = 0;
    for (let i = 0; i < frame; i++) rms += buf[s + i] * buf[s + i];
    rms = Math.sqrt(rms / frame);
    if (rms < 0.02) { freqs.push(0); continue; }
    let e0 = 0;
    for (let i = 0; i < frame; i++) e0 += buf[s + i] * buf[s + i];
    const corr = new Float32Array(maxLag + 1);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0, e1 = 0;
      for (let i = 0; i < frame; i++) { c += buf[s + i] * buf[s + i + lag]; e1 += buf[s + i + lag] * buf[s + i + lag]; }
      corr[lag] = c / Math.sqrt(e0 * e1 + 1e-12);
    }
    let best = 0, bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) if (corr[lag] > best) { best = corr[lag]; bestLag = lag; }
    // prefer the shortest lag close to the best peak (avoids octave errors)
    for (let lag = minLag; lag <= maxLag; lag++) if (corr[lag] > 0.9 * best && corr[lag] >= corr[lag - 1] && corr[lag] >= (corr[lag + 1] ?? 0)) { bestLag = lag; break; }
    freqs.push(best > 0.6 ? SR / bestLag : 0);
  }
  return { freqs, hopSec: hop / SR };
}

/** Pitch track → note segments [{midi, start, dur}] quantised to semitones. */
export function segmentNotes({ freqs, hopSec }, minDur = 0.08) {
  const midis = freqs.map(f => (f > 0 ? Math.round(69 + 12 * Math.log2(f / 440)) : null));
  // median filter of 5
  const sm = midis.map((_, i) => {
    const w = midis.slice(Math.max(0, i - 2), i + 3).filter(v => v !== null).sort((a, b) => a - b);
    return midis[i] === null || w.length < 3 ? null : w[Math.floor(w.length / 2)];
  });
  const segs = [];
  let cur = null;
  sm.forEach((m, i) => {
    if (cur && m === cur.midi) { cur.end = i + 1; return; }
    if (cur) segs.push(cur);
    cur = m === null ? null : { midi: m, startF: i, end: i + 1 };
  });
  if (cur) segs.push(cur);
  return segs.map(s => ({ midi: s.midi, start: s.startF * hopSec, dur: (s.end - s.startF) * hopSec })).filter(s => s.dur >= minDur);
}
