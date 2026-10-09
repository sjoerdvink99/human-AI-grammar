// @ts-check
// tool_1 modify — symbolic music refinement module.
// Applies refinement_rules (music-theory adjustments) to matched_pattern and produces symbolic_sketch.
import { beatsPerBar, chordFromNumeral, degreeToMidi, numeralInMode, tonicMidi } from './theory.js';

/**
 * @typedef {{ pitch: number, start: number, dur: number, vel: number }} Note
 * @typedef {{ name: string, instrument: string, notes: Note[] }} Track
 * @typedef {{ title: string, tempo: number, timeSignature: string, beatsPerBar: number, key: string, mode: string,
 *   bars: number, tracks: Track[], chordsPerBar: string[], sections?: { name: string, startBar: number, bars: number }[] }} Score
 */

export const DRUM_PITCH = { kick: 36, snare: 38, hat: 42, crash: 49 };
const round = (x) => Math.round(x * 1000) / 1000;

/** Move off-beat eighths later to create swing. */
function swingTime(t, swing) {
  const frac = t - Math.floor(t);
  return Math.abs(frac - 0.5) < 1e-6 ? t + swing * 0.33 : t;
}

/** Fit a phrase position written for `fromBpb` beats-per-bar into `toBpb`. */
function remeter(t, fromBpb, toBpb) {
  if (fromBpb === toBpb) return t;
  const bar = Math.floor(t / fromBpb);
  return bar * toBpb + ((t - bar * fromBpb) * toBpb) / fromBpb;
}

/** Apply melody density: sparse keeps strong-beat notes, busy adds passing notes. */
export function applyDensity(melody, density) {
  if (density === 'sparse') {
    const kept = melody.filter(([, s]) => Number.isInteger(s) && s % 2 === 0);
    return kept.map(([d, s], i) => [d, s, Math.min(2, (kept[i + 1]?.[1] ?? s + 2) - s)]);
  }
  if (density === 'busy') {
    const out = [];
    melody.forEach(([d, s, dur], i) => {
      const next = melody[i + 1]?.[0] ?? d;
      if (dur >= 1) {
        out.push([d, s, dur / 2]);
        const step = next > d ? 1 : next < d ? -1 : 1;
        out.push([d + step, s + dur / 2, dur / 2]);
      } else out.push([d, s, dur]);
    });
    return out;
  }
  return melody.map((n) => [...n]);
}

/**
 * @param {{ melody: number[][], phraseBars: number, fromBpb: number, bpb: number, bars: number, key: string, mode: string,
 *   octave: number, swing: number, endOnTonic?: boolean, vel?: number }} o
 * @returns {Note[]}
 */
export function buildMelody(o) {
  const notes = [];
  const phraseBeats = o.phraseBars * o.bpb;
  const reps = Math.ceil(o.bars / o.phraseBars);
  for (let r = 0; r < reps; r++) {
    o.melody.forEach(([deg, s, dur], i) => {
      let d = deg;
      const isLast = r === reps - 1 && i === o.melody.length - 1;
      if (isLast && o.endOnTonic) d = deg > 4 ? 8 : 1;
      const start = r * phraseBeats + remeter(s, o.fromBpb, o.bpb);
      if (start >= o.bars * o.bpb) return;
      const length = (dur * o.bpb) / o.fromBpb;
      notes.push({ pitch: degreeToMidi(d, o.key, o.mode, o.octave), start: round(swingTime(start, o.swing)), dur: round(Math.max(0.2, length * 0.95)), vel: o.vel ?? 92 });
    });
  }
  return notes;
}

/** Chord hit positions within a bar, by rhythm feel. */
function chordHits(rhythm, bpb, energy) {
  switch (rhythm) {
    case 'swing': return [[0, 1.5], [1.5, bpb - 1.5]];
    case 'syncopated': return Array.from({ length: bpb }, (_, b) => [b + 0.5, 0.4]);
    case 'half-time': return [[0, bpb]];
    case 'driving': return Array.from({ length: bpb * 2 }, (_, i) => [i * 0.5, 0.45]);
    default: return energy >= 3 ? Array.from({ length: bpb }, (_, b) => [b, 0.9]) : [[0, bpb]];
  }
}

/**
 * @param {{ chords: string[], bars: number, bpb: number, key: string, mode: string, convertMode: string|null,
 *   voicing: string, rhythm: string, energy: number, swing: number, vel?: number }} o
 */
export function buildChords(o) {
  const notes = [];
  const base = tonicMidi(o.key, 4) - 12 * (tonicMidi(o.key, 4) > 62 ? 1 : 0);
  for (let bar = 0; bar < o.bars; bar++) {
    const { root, intervals } = chordFromNumeral(o.chords[bar % o.chords.length], o.convertMode);
    let pitches;
    if (o.voicing === 'power') pitches = [0, 7, 12];
    else if (o.voicing === 'open') pitches = [0, 7, intervals[1] + 12];
    else if (o.voicing === 'sevenths') pitches = intervals.length > 3 ? intervals : [...intervals, intervals[1] === 4 && root % 12 !== 7 ? 11 : 10];
    else pitches = intervals;
    for (const [s, dur] of chordHits(o.rhythm, o.bpb, o.energy)) {
      for (const p of pitches) {
        notes.push({ pitch: base + root + p, start: round(swingTime(bar * o.bpb + s, o.swing)), dur: round(dur), vel: o.vel ?? 64 });
      }
    }
  }
  return notes;
}

/** @param {{ chords: string[], bars: number, bpb: number, key: string, convertMode: string|null, style: string, swing: number, vel?: number }} o */
export function buildBass(o) {
  const notes = [];
  const base = tonicMidi(o.key, 2);
  const push = (pitch, start, dur) => notes.push({ pitch, start: round(swingTime(start, o.swing)), dur: round(dur), vel: o.vel ?? 90 });
  for (let bar = 0; bar < o.bars; bar++) {
    const { root, intervals } = chordFromNumeral(o.chords[bar % o.chords.length], o.convertMode);
    const next = chordFromNumeral(o.chords[(bar + 1) % o.chords.length], o.convertMode).root;
    const r = base + root;
    const t = bar * o.bpb;
    switch (o.style) {
      case 'root-fifth': push(r, t, 1.8); if (o.bpb > 2) push(r + 7, t + 2, Math.min(1.8, o.bpb - 2)); break;
      case 'octave': for (let i = 0; i < o.bpb * 2; i++) push(i % 2 ? r + 12 : r, t + i * 0.5, 0.45); break;
      case 'walking': {
        const line = [r, r + intervals[1], r + 7, base + next + (next > root ? -1 : 1)];
        for (let b = 0; b < o.bpb; b++) push(line[b % 4], t + b, 0.9);
        break;
      }
      case 'syncopated': push(r, t, 0.7); push(r, t + 0.75, 0.5); if (o.bpb > 2) push(r + 7, t + 2.5, 0.4); push(r + 12, t + o.bpb - 0.5, 0.4); break;
      default: push(r, t, o.bpb - 0.1);
    }
  }
  return notes;
}

/** Sustained open-voiced chord layer (one long chord per bar), for pads, strings or bells. */
export function buildLayer(o) {
  return buildChords({ ...o, mode: '', voicing: 'open', rhythm: 'half-time', energy: 1, swing: 0, vel: 48 })
    .map((n) => ({ ...n, pitch: n.pitch + 12 }));
}

/** Resample a step grid (16ths) to a new number of steps per bar. */
function resampleGrid(grid, steps) {
  if (grid.length === steps) return grid;
  return Array.from({ length: steps }, (_, i) => grid[Math.floor((i * grid.length) / steps)]).join('');
}

/** @param {{ drums: {kick:string, snare:string, hat:string}, bars: number, bpb: number, intensity: string, swing: number }} o */
export function buildDrums(o) {
  if (o.intensity === 'none') return [];
  const notes = [];
  const steps = o.bpb * 4;
  const scale = { light: 0.65, medium: 0.85, heavy: 1 }[o.intensity] ?? 0.85;
  for (let bar = 0; bar < o.bars; bar++) {
    for (const part of /** @type {const} */ (['kick', 'snare', 'hat'])) {
      let grid = resampleGrid(o.drums[part], steps);
      if (part === 'hat' && o.intensity === 'light') grid = grid.replace(/./g, (c, i) => (i % 4 === 0 && c !== '.' ? c : '.'));
      if (part === 'hat' && o.intensity === 'heavy') grid = grid.replace(/./g, (c, i) => (i % 2 === 0 ? 'x' : c));
      if (part === 'snare' && o.intensity === 'heavy' && bar % 4 === 3) grid = grid.slice(0, steps - 4) + 'xxxx';
      [...grid].forEach((c, i) => {
        if (c === '.') return;
        const vel = Math.round((c === 'o' ? 115 : part === 'hat' ? 70 : 100) * scale);
        notes.push({ pitch: DRUM_PITCH[part], start: round(swingTime(bar * o.bpb + i / 4, o.swing)), dur: 0.2, vel });
      });
    }
    if (o.intensity === 'heavy' && bar % 4 === 0) notes.push({ pitch: DRUM_PITCH.crash, start: bar * o.bpb, dur: 1, vel: 100 });
  }
  return notes;
}

/**
 * tool_1 modify: matched_pattern + refinement_rules (+ attributes for meter, rhythm and energy) → symbolic_sketch.
 * @param {import('./patterns.js').Pattern} pattern
 * @param {import('./schema.js').RefinementRules} rules
 * @param {import('./schema.js').Attributes} attributes
 * @returns {Score}
 */
export function refinePattern(pattern, rules, attributes) {
  const bpb = beatsPerBar(attributes.timeSignature);
  const fromBpb = beatsPerBar(pattern.timeSignature);
  const convertMode = rules.mode !== pattern.mode ? rules.mode : null;
  const swing = attributes.rhythm === 'swing' ? Math.max(rules.swing, 0.2) : rules.swing;
  const ti = rules.trackInstruments;
  const tracks = [
    { name: 'Melody', instrument: ti.melody, notes: buildMelody({ melody: applyDensity(pattern.melody, rules.melodyDensity), phraseBars: 4, fromBpb, bpb, bars: rules.bars, key: rules.transposeTo, mode: rules.mode, octave: rules.melodyOctave, swing, endOnTonic: true }) },
    { name: 'Chords', instrument: ti.chords, notes: buildChords({ chords: pattern.chords, bars: rules.bars, bpb, key: rules.transposeTo, mode: rules.mode, convertMode, voicing: rules.voicing, rhythm: attributes.rhythm, energy: attributes.energy, swing }) },
    { name: 'Bass', instrument: ti.bass, notes: buildBass({ chords: pattern.chords, bars: rules.bars, bpb, key: rules.transposeTo, convertMode, style: pattern.bass, swing }) },
  ];
  // Chosen instruments that no part uses get a sustained chord layer, so every chosen instrument is heard.
  const used = new Set([ti.melody, ti.chords, ti.bass]);
  for (const inst of attributes.instruments.filter((i) => i !== 'drums' && i !== 'bass' && !used.has(i)).slice(0, 2)) {
    tracks.push({ name: `Layer ${inst}`, instrument: inst, notes: buildLayer({ chords: pattern.chords, bars: rules.bars, bpb, key: rules.transposeTo, convertMode }) });
  }
  if (ti.drums) tracks.push({ name: 'Drums', instrument: 'drums', notes: buildDrums({ drums: pattern.drums, bars: rules.bars, bpb, intensity: rules.drumIntensity, swing }) });
  return {
    title: attributes.title, tempo: rules.tempo, timeSignature: attributes.timeSignature, beatsPerBar: bpb,
    key: rules.transposeTo, mode: rules.mode, bars: rules.bars, tracks,
    // Chord labels are written in the sketch's own mode, so later steps (model_3) read the harmony that actually sounds.
    chordsPerBar: Array.from({ length: rules.bars }, (_, i) => {
      const rn = pattern.chords[i % pattern.chords.length];
      return convertMode ? numeralInMode(rn, convertMode) : rn;
    }),
  };
}
