// @ts-check
// Types and validation for the design's representations.
// Constraints are enforced here, where representations are produced, not only stated in prompts.

export const GENRES = ['pop', 'rock', 'hip-hop', 'electronic', 'lo-fi', 'jazz', 'folk', 'cinematic', 'funk', 'reggae', 'ballad', 'chiptune'];
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const MODES = ['major', 'minor'];
export const TIME_SIGNATURES = ['4/4', '3/4', '6/8'];
export const RHYTHMS = ['straight', 'swing', 'syncopated', 'half-time', 'driving'];
export const INSTRUMENTS = ['piano', 'synth', 'guitar', 'bass', 'drums', 'strings', 'pad', 'bell'];
export const BARS = [4, 8];
export const ATTRIBUTE_FIELDS = ['title', 'genre', 'mood', 'tempo', 'key', 'mode', 'timeSignature', 'rhythm', 'instruments', 'energy', 'bars'];

/**
 * @typedef {{ title: string, genre: string, mood: string, tempo: number, key: string, mode: string,
 *   timeSignature: string, rhythm: string, instruments: string[], energy: number, bars: number }} Attributes
 * @typedef {{ attribute: string, explanation: string, question: string }} Guidance
 * @typedef {{ transposeTo: string, mode: string, tempo: number, swing: number, voicing: string,
 *   melodyDensity: string, melodyOctave: number, drumIntensity: string, bars: number,
 *   trackInstruments: { melody: string, chords: string, bass: string, drums: boolean }, rationale: string[] }} RefinementRules
 */

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const pick = (v, set, dflt) => {
  if (typeof v !== 'string') return dflt;
  const lower = v.trim().toLowerCase();
  return set.find((s) => s.toLowerCase() === lower) ?? dflt;
};
const KEY_ALIASES = { DB: 'C#', 'D#': 'Eb', GB: 'F#', 'G#': 'Ab', 'A#': 'Bb' };

/** @param {any} k */
export function normalizeKey(k) {
  if (typeof k !== 'string') return 'C';
  const s = k.trim().replace('♯', '#').replace('♭', 'b');
  const up = s.toUpperCase();
  if (KEY_ALIASES[up]) return KEY_ALIASES[up];
  return KEYS.find((x) => x.toUpperCase() === up) ?? 'C';
}

/** @param {any} a @returns {Attributes} */
export function normalizeAttributes(a = {}) {
  const instruments = Array.isArray(a.instruments)
    ? [...new Set(a.instruments.map((i) => pick(i, INSTRUMENTS, null)).filter(Boolean))]
    : [];
  return {
    title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 60) : 'Untitled idea',
    genre: pick(a.genre, GENRES, 'pop'),
    mood: typeof a.mood === 'string' && a.mood.trim() ? a.mood.trim().slice(0, 40) : 'happy',
    tempo: Math.round(clamp(Number(a.tempo) || 100, 60, 180)),
    key: normalizeKey(a.key),
    mode: pick(a.mode, MODES, 'major'),
    timeSignature: pick(a.timeSignature, TIME_SIGNATURES, '4/4'),
    rhythm: pick(a.rhythm, RHYTHMS, 'straight'),
    instruments: instruments.length ? instruments : ['piano', 'bass', 'drums'],
    energy: Math.round(clamp(Number(a.energy) || 3, 1, 5)),
    bars: BARS.includes(Number(a.bars)) ? Number(a.bars) : 8,
  };
}

/** @param {any} list @returns {Guidance[]} */
export function normalizeGuidance(list) {
  if (!Array.isArray(list)) throw new Error('guidance must be a list');
  const out = list
    .filter((g) => g && typeof g.explanation === 'string' && g.explanation.trim())
    .map((g) => ({
      attribute: pick(g.attribute, [...ATTRIBUTE_FIELDS, 'overall'], 'overall'),
      explanation: g.explanation.trim(),
      question: typeof g.question === 'string' ? g.question.trim() : '',
    }));
  if (!out.length) throw new Error('model returned no guidance');
  return out;
}

/** @param {any} r @param {Attributes} attrs @returns {RefinementRules} */
export function normalizeRules(r = {}, attrs) {
  const t = r.trackInstruments || {};
  // Parts may only use instruments the learner chose (fallback: piano when only drums were chosen).
  const chosen = attrs.instruments.filter((i) => i !== 'drums');
  const melodic = chosen.length ? chosen : ['piano'];
  const part = (v, preferred) => pick(v, melodic, preferred.find((i) => melodic.includes(i)) || melodic[0]);
  return {
    // The learner keeps control: key, mode and tempo always follow their attributes.
    transposeTo: attrs.key,
    mode: attrs.mode,
    tempo: attrs.tempo,
    swing: clamp(Number(r.swing) || 0, 0, 0.5),
    voicing: pick(r.voicing, ['triads', 'sevenths', 'power', 'open'], 'triads'),
    melodyDensity: pick(r.melodyDensity, ['sparse', 'normal', 'busy'], 'normal'),
    melodyOctave: Math.round(clamp(Number(r.melodyOctave) || 5, 4, 6)),
    drumIntensity: pick(r.drumIntensity, ['none', 'light', 'medium', 'heavy'], 'medium'),
    bars: attrs.bars,
    trackInstruments: {
      melody: part(t.melody, ['synth', 'piano', 'bell', 'guitar', 'strings']),
      chords: part(t.chords, ['piano', 'guitar', 'pad', 'strings', 'synth']),
      bass: part(t.bass, ['bass', 'synth', 'piano']),
      // Drums only play when the learner picked them.
      drums: attrs.instruments.includes('drums') && t.drums !== false,
    },
    rationale: Array.isArray(r.rationale) ? r.rationale.filter((x) => typeof x === 'string').slice(0, 8) : [],
  };
}

/** JSON schema of Attributes given to the model (enums mirror the sets above). */
export const ATTRIBUTES_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    genre: { type: 'string', enum: GENRES },
    mood: { type: 'string' },
    tempo: { type: 'integer', minimum: 60, maximum: 180 },
    key: { type: 'string', enum: KEYS },
    mode: { type: 'string', enum: MODES },
    timeSignature: { type: 'string', enum: TIME_SIGNATURES },
    rhythm: { type: 'string', enum: RHYTHMS },
    instruments: { type: 'array', items: { type: 'string', enum: INSTRUMENTS } },
    energy: { type: 'integer', minimum: 1, maximum: 5 },
    bars: { type: 'integer', enum: BARS },
  },
  required: ATTRIBUTE_FIELDS,
};

export const GUIDANCE_JSON_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      attribute: { type: 'string', enum: [...ATTRIBUTE_FIELDS, 'overall'] },
      explanation: { type: 'string' },
      question: { type: 'string' },
    },
    required: ['attribute', 'explanation', 'question'],
  },
};
