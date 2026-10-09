// @ts-check
// Deterministic renderers shared by tool_2 (sketch preview) and model_3 (full song):
// a small additive synthesizer to WAV, a Standard MIDI File writer, and an SVG piano roll.
import { DRUM_PITCH } from './tool1-refine.js';

export const SAMPLE_RATE = 22050;

const freq = (p) => 440 * 2 ** ((p - 69) / 12);

/** Per-instrument timbre: harmonic amplitudes, attack and decay (seconds), sustain factor. */
const TIMBRE = {
  piano: { h: [1, 0.5, 0.25, 0.12], attack: 0.005, decay: 1.2, gain: 0.32 },
  synth: { h: [1, 0.5, 0.33, 0.25, 0.2, 0.16], attack: 0.01, decay: 3, gain: 0.2 },
  guitar: { h: [1, 0.6, 0.3, 0.2, 0.1], attack: 0.003, decay: 0.7, gain: 0.3 },
  bass: { h: [1, 0.35, 0.1], attack: 0.01, decay: 2, gain: 0.5 },
  strings: { h: [1, 0.45, 0.3, 0.2, 0.12], attack: 0.15, decay: 6, gain: 0.2 },
  pad: { h: [1, 0.3, 0.15], attack: 0.3, decay: 8, gain: 0.2, detune: 0.004 },
  bell: { h: [1, 0, 0.4, 0, 0.25], attack: 0.002, decay: 0.9, gain: 0.25, inharmonic: true },
};

let seed = 12345;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff) * 2 - 1; };

function renderDrum(buf, pitch, t0, vel) {
  const v = vel / 127;
  const start = Math.floor(t0 * SAMPLE_RATE);
  const len = Math.floor((pitch === DRUM_PITCH.crash ? 1.2 : pitch === DRUM_PITCH.kick ? 0.35 : pitch === DRUM_PITCH.snare ? 0.2 : 0.06) * SAMPLE_RATE);
  let phase = 0;
  let lp = 0;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let s = 0;
    if (pitch === DRUM_PITCH.kick) {
      const f = 45 + 110 * Math.exp(-t * 30);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      s = Math.sin(phase) * Math.exp(-t * 9) * 0.9;
    } else if (pitch === DRUM_PITCH.snare) {
      s = (noise() * 0.6 + Math.sin(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 22) * 0.5;
    } else {
      const n = noise();
      lp = lp * 0.3 + n * 0.7;
      s = (n - lp) * Math.exp(-t * (pitch === DRUM_PITCH.crash ? 3.5 : 60)) * 0.35;
    }
    buf[start + i] += s * v;
  }
}

function renderTone(buf, instrument, pitch, t0, dur, vel) {
  const tb = TIMBRE[instrument] || TIMBRE.piano;
  const f = freq(pitch);
  const start = Math.floor(t0 * SAMPLE_RATE);
  const release = 0.08;
  const len = Math.floor((dur + release) * SAMPLE_RATE);
  const amp = (vel / 127) * tb.gain;
  for (let i = 0; i < len && start + i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    let env = t < tb.attack ? t / tb.attack : Math.exp(-(t - tb.attack) / tb.decay);
    if (t > dur) env *= Math.max(0, 1 - (t - dur) / release);
    let s = 0;
    for (let k = 0; k < tb.h.length; k++) {
      if (!tb.h[k]) continue;
      const fk = f * (k + 1) * (tb.inharmonic ? 1 + k * 0.07 : 1);
      if (fk > SAMPLE_RATE / 2.2) break;
      s += tb.h[k] * Math.sin(2 * Math.PI * fk * t);
      if (tb.detune) s += tb.h[k] * 0.6 * Math.sin(2 * Math.PI * fk * (1 + tb.detune) * t);
    }
    buf[start + i] += s * env * amp;
  }
}

/**
 * Render a score to mono 16-bit PCM WAV.
 * @param {import('./tool1-refine.js').Score} score
 * @returns {Buffer}
 */
export function renderWav(score) {
  const spb = 60 / score.tempo;
  const totalBeats = score.bars * score.beatsPerBar;
  const n = Math.ceil((totalBeats * spb + 1.5) * SAMPLE_RATE);
  const buf = new Float32Array(n);
  for (const track of score.tracks) {
    for (const note of track.notes) {
      if (track.instrument === 'drums') renderDrum(buf, note.pitch, note.start * spb, note.vel);
      else renderTone(buf, track.instrument, note.pitch, note.start * spb, note.dur * spb, note.vel);
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
  const norm = peak > 0 ? 0.89 / peak : 1;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVE', 8);
  out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(SAMPLE_RATE, 24); out.writeUInt32LE(SAMPLE_RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i] * norm)) * 32767), 44 + i * 2);
  return out;
}

/** Read samples back from a WAV produced by renderWav (used by tool_3 analysis). */
export function readWav(buf) {
  const n = (buf.length - 44) / 2;
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = buf.readInt16LE(44 + i * 2) / 32768;
  return { sampleRate: buf.readUInt32LE(24), samples: s };
}

const GM_PROGRAM = { piano: 0, synth: 81, guitar: 25, bass: 33, strings: 48, pad: 89, bell: 10 };

function varLen(v) {
  const bytes = [v & 0x7f];
  while ((v >>= 7)) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

/**
 * Standard MIDI File (format 1) for a score.
 * @param {import('./tool1-refine.js').Score} score
 */
export function writeMidi(score) {
  const PPQ = 480;
  const chunk = (type, data) => {
    const h = Buffer.alloc(8); h.write(type, 0); h.writeUInt32BE(data.length, 4);
    return Buffer.concat([h, Buffer.from(data)]);
  };
  const usPerBeat = Math.round(60000000 / score.tempo);
  const [num, den] = score.timeSignature.split('/').map(Number);
  const tempoTrack = [0, 0xff, 0x51, 3, (usPerBeat >> 16) & 255, (usPerBeat >> 8) & 255, usPerBeat & 255,
    0, 0xff, 0x58, 4, num, Math.log2(den), 24, 8, 0, 0xff, 0x2f, 0];
  const tracks = score.tracks.map((tr, idx) => {
    const ch = tr.instrument === 'drums' ? 9 : Math.min(idx, 8);
    const events = [];
    for (const n of tr.notes) {
      const on = Math.round(n.start * PPQ);
      events.push([on, 0x90 | ch, n.pitch, Math.max(1, Math.min(127, n.vel))]);
      events.push([on + Math.max(1, Math.round(n.dur * PPQ)), 0x80 | ch, n.pitch, 0]);
    }
    events.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const data = [];
    const name = Buffer.from(tr.name);
    data.push(0, 0xff, 0x03, name.length, ...name);
    if (ch !== 9) data.push(0, 0xc0 | ch, GM_PROGRAM[tr.instrument] ?? 0);
    let last = 0;
    for (const [t, st, p, v] of events) { data.push(...varLen(t - last), st, p, v); last = t; }
    data.push(0, 0xff, 0x2f, 0);
    return chunk('MTrk', data);
  });
  const header = Buffer.alloc(14);
  header.write('MThd', 0); header.writeUInt32BE(6, 4); header.writeUInt16BE(1, 8);
  header.writeUInt16BE(tracks.length + 1, 10); header.writeUInt16BE(PPQ, 12);
  return Buffer.concat([header, chunk('MTrk', tempoTrack), ...tracks]);
}

export const TRACK_COLORS = { Melody: '#ff6b6b', Chords: '#4dabf7', Bass: '#51cf66', Drums: '#fab005', Lead: '#ff6b6b', Counter: '#cc5de8' };

/**
 * Piano-roll SVG for a score.
 * @param {import('./tool1-refine.js').Score} score
 */
export function pianoRollSvg(score, width = 960) {
  const pitched = score.tracks.filter((t) => t.instrument !== 'drums').flatMap((t) => t.notes.map((n) => n.pitch));
  const lo = Math.min(...pitched) - 1;
  const hi = Math.max(...pitched) + 1;
  const drumRows = score.tracks.some((t) => t.instrument === 'drums') ? 4 : 0;
  const rowH = Math.max(3, Math.min(8, 260 / (hi - lo + 1)));
  const top = 22;
  const rollH = (hi - lo + 1) * rowH;
  const drumTop = top + rollH + 8;
  const height = drumTop + drumRows * 9 + 6;
  const totalBeats = score.bars * score.beatsPerBar;
  const left = 34;
  const x = (b) => left + (b / totalBeats) * (width - left - 6);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="pianoroll" role="img" aria-label="Piano roll of ${escapeXml(score.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#14161f" rx="8"/>`];
  for (let p = lo; p <= hi; p++) {
    if ([1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12)) parts.push(`<rect x="${left}" y="${top + (hi - p) * rowH}" width="${width - left - 6}" height="${rowH}" fill="#1b1e2a"/>`);
    if (p % 12 === 0) parts.push(`<text x="4" y="${top + (hi - p) * rowH + rowH}" fill="#6c7293" font-size="9">C${p / 12 - 1}</text>`);
  }
  for (let bar = 0; bar <= score.bars; bar++) {
    const bx = x(bar * score.beatsPerBar);
    parts.push(`<line x1="${bx}" y1="${top - 4}" x2="${bx}" y2="${height - 4}" stroke="#2f3447" stroke-width="1"/>`);
    if (bar < score.bars) {
      const chord = score.chordsPerBar?.[bar] ?? '';
      parts.push(`<text x="${bx + 3}" y="14" fill="#9aa0bd" font-size="10">${bar + 1}${chord ? ' · ' + escapeXml(chord) : ''}</text>`);
    }
  }
  for (const s of score.sections || []) {
    parts.push(`<text x="${x(s.startBar * score.beatsPerBar) + 3}" y="${height - 8}" fill="#e9ecef" font-size="10" font-weight="bold">${escapeXml(s.name)}</text>`);
  }
  for (const tr of score.tracks) {
    const color = TRACK_COLORS[tr.name] || (tr.name.startsWith('Layer') ? '#b197fc' : '#adb5bd');
    for (const n of tr.notes) {
      if (tr.instrument === 'drums') {
        const row = [DRUM_PITCH.crash, DRUM_PITCH.hat, DRUM_PITCH.snare, DRUM_PITCH.kick].indexOf(n.pitch);
        parts.push(`<rect x="${x(n.start)}" y="${drumTop + row * 9}" width="${Math.max(2, x(n.start + 0.2) - x(n.start))}" height="7" fill="${color}" opacity="${(n.vel / 127).toFixed(2)}"/>`);
      } else {
        parts.push(`<rect x="${x(n.start)}" y="${top + (hi - n.pitch) * rowH}" width="${Math.max(2, x(n.start + n.dur) - x(n.start))}" height="${rowH - 0.5}" rx="1.5" fill="${color}" opacity="${tr.name === 'Chords' ? 0.55 : 0.9}"/>`);
      }
    }
  }
  parts.push(`<line class="playhead" x1="${left}" y1="${top - 4}" x2="${left}" y2="${height - 4}" stroke="#fff" stroke-width="1.5" data-left="${left}" data-right="${width - 6}" data-width="${width}"/>`);
  parts.push('</svg>');
  return parts.join('');
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
}
