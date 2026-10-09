// @ts-check
// Shared music-theory helpers used by tool_1 (refinement), model_3 (rendering of arrangements), and tool_3 (analysis).
import { KEYS } from './schema.js';

export const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** @param {string} ts */
export const beatsPerBar = (ts) => (ts === '3/4' || ts === '6/8' ? 3 : 4);

/** MIDI pitch of the tonic in a given octave (C4 = 60), folded so the tonic stays near C of that octave. */
export function tonicMidi(key, octave) {
  const k = KEYS.indexOf(key);
  return 12 * (octave + 1) + (k >= 0 ? k : 0) - (k >= 6 ? 12 : 0);
}

/** Scale degree (1..7, 8..14 up an octave, negative down an octave) → MIDI pitch. */
export function degreeToMidi(degree, key, mode, octave) {
  const scale = SCALES[mode] || SCALES.major;
  let d = Math.trunc(degree);
  if (d === 0) d = 1;
  let oct = 0;
  if (d < 0) { oct = -1; d = -d; }
  const idx = d - 1;
  oct += Math.floor(idx / 7);
  return tonicMidi(key, octave) + 12 * oct + scale[((idx % 7) + 7) % 7];
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const RN = /^(b|#)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(°|o)?(M7|7)?$/;

/**
 * Parse a roman numeral such as "bVII", "ii7", "IM7", "vii°".
 * @returns {{ degree: number, shift: number, quality: 'major'|'minor'|'dim', seventh: null|'dom'|'maj'|'min'|'half' }}
 */
export function parseNumeral(rn) {
  const m = RN.exec(rn.trim());
  if (!m) throw new Error(`bad roman numeral: ${rn}`);
  const [, acc, num, dim, sev] = m;
  const degree = NUMERALS.indexOf(num.toUpperCase());
  const upper = num === num.toUpperCase();
  const quality = dim ? 'dim' : upper ? 'major' : 'minor';
  let seventh = null;
  if (sev === 'M7') seventh = 'maj';
  else if (sev === '7') seventh = quality === 'dim' ? 'half' : upper ? 'dom' : 'min';
  return { degree, shift: acc === 'b' ? -1 : acc === '#' ? 1 : 0, quality, seventh };
}

const QUALITY = { major: [0, 4, 7], minor: [0, 3, 7], dim: [0, 3, 6] };
const SEVENTH = { dom: 10, maj: 11, min: 10, half: 10 };

/**
 * Chord as semitone offsets from the tonic: { root, intervals }.
 * When `diatonicMode` is set, the chord is rebuilt from that mode's scale on the same degree
 * (used when the refinement rules change the pattern's mode).
 */
export function chordFromNumeral(rn, diatonicMode = null) {
  const c = parseNumeral(rn);
  if (diatonicMode) {
    const s = SCALES[diatonicMode];
    const at = (i) => s[i % 7] + 12 * Math.floor(i / 7);
    const root = s[c.degree];
    const tones = [0, 2, 4].concat(c.seventh ? [6] : []).map((o) => at(c.degree + o) - root);
    return { root, intervals: tones };
  }
  const root = SCALES.major[c.degree] + c.shift;
  const intervals = [...QUALITY[c.quality]];
  if (c.seventh) intervals.push(SEVENTH[c.seventh]);
  return { root, intervals };
}

/** Rewrite a numeral as the diatonic chord on the same degree in `mode` (e.g. "vi" in minor → "bVI"). */
export function numeralInMode(rn, mode) {
  const { degree, seventh } = parseNumeral(rn);
  const { root, intervals } = chordFromNumeral(rn, mode);
  const shift = root - SCALES.major[degree];
  const third = intervals[1], fifth = intervals[2];
  const dim = fifth === 6;
  const name = third === 4 ? NUMERALS[degree] : NUMERALS[degree].toLowerCase();
  const sev = seventh ? (intervals[3] === 11 ? 'M7' : '7') : '';
  return `${shift < 0 ? 'b' : shift > 0 ? '#' : ''}${name}${dim ? '°' : ''}${sev}`;
}

export const midiToName = (p) => `${NOTE_NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
