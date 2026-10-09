// Types and validators for the structured representations (r8, r10, r11, model_6 score).

/** r11 is one value from this fixed set. */
export const INSTRUMENTS = ['piano', 'marimba', 'flute', 'strings', 'bell', 'synth'];

const KEYS = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];

function str(o, k, max = 2000) {
  if (typeof o[k] !== 'string' || !o[k].trim()) throw new Error(`field "${k}" must be a non-empty string`);
  return o[k].trim().slice(0, max);
}
function strList(o, k, min = 1, max = 8) {
  if (!Array.isArray(o[k]) || o[k].length < min) throw new Error(`field "${k}" must be a list of at least ${min} strings`);
  return o[k].slice(0, max).map(String);
}

/** r8: scene brief (artifact record) */
export function validateBrief(o) {
  const palette = strList(o, 'palette', 2, 6);
  for (const c of palette) if (!/^#[0-9a-fA-F]{6}$/.test(c)) throw new Error(`palette colour "${c}" is not #rrggbb`);
  return {
    title: str(o, 'title', 80),
    setting: str(o, 'setting', 400),
    characters: strList(o, 'characters', 0, 5),
    mood: str(o, 'mood', 80),
    time_of_day: str(o, 'time_of_day', 40),
    palette,
    story: str(o, 'story', 1200),
  };
}

/** r10: music brief (instruction record) */
export function validateMusicBrief(o) {
  const tempo = Number(o.tempo_bpm);
  if (!(tempo >= 50 && tempo <= 180)) throw new Error('tempo_bpm must be 50–180');
  const key = String(o.key || '').trim();
  if (!KEYS.includes(key)) throw new Error(`key must be one of ${KEYS.join(' ')}`);
  const mode = String(o.mode || '').toLowerCase();
  if (!['major', 'minor'].includes(mode)) throw new Error('mode must be major or minor');
  const bars = Math.round(Number(o.bars));
  if (!(bars >= 4 && bars <= 16)) throw new Error('bars must be 4–16');
  const ts = String(o.time_signature || '');
  if (!['4/4', '3/4', '6/8'].includes(ts)) throw new Error('time_signature must be 4/4, 3/4 or 6/8');
  return { tempo_bpm: Math.round(tempo), key, mode, time_signature: ts, bars, mood: str(o, 'mood', 200), dynamics: str(o, 'dynamics', 200), style_notes: str(o, 'style_notes', 400) };
}

/** r11: selection categorical — enforced against the fixed set, not just requested in the prompt. */
export function validateInstrument(text) {
  const t = String(text).toLowerCase();
  const found = INSTRUMENTS.filter(i => new RegExp(`\\b${i}\\b`).test(t));
  if (found.length !== 1) throw new Error(`answer with exactly one of: ${INSTRUMENTS.join(', ')}`);
  return found[0];
}

const NOTE_RE = /^([A-G])(#|b)?(\d)$/;
export function noteToMidi(n) {
  const m = NOTE_RE.exec(String(n).trim());
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + base + acc;
}

/** model_6 score: {melody:[{note,beats}], bass:[{note,beats}]} where note is like "E4" or "rest". */
export function validateScore(o, totalBeats) {
  const voice = (k, lo, hi) => {
    if (!Array.isArray(o[k]) || o[k].length === 0) throw new Error(`"${k}" must be a non-empty list`);
    let beats = 0;
    const out = [];
    for (const ev of o[k]) {
      const b = Number(ev.beats);
      if (!(b > 0 && b <= 8)) throw new Error(`${k}: beats must be in (0, 8]`);
      const isRest = String(ev.note).toLowerCase() === 'rest';
      const midi = isRest ? null : noteToMidi(ev.note);
      if (!isRest && (midi === null || midi < lo || midi > hi)) throw new Error(`${k}: note "${ev.note}" invalid or out of range`);
      out.push({ note: isRest ? 'rest' : String(ev.note), midi, beats: b });
      beats += b;
    }
    if (Math.abs(beats - totalBeats) > Math.max(1, totalBeats * 0.15)) throw new Error(`${k} lasts ${beats} beats, expected ${totalBeats}`);
    return out;
  };
  return { melody: voice('melody', 55, 88), bass: voice('bass', 33, 60) };
}

export function beatsPerBar(ts) { return ts === '3/4' ? 3 : ts === '6/8' ? 3 : 4; }
