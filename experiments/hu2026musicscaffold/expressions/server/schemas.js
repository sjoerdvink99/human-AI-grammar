// Typed representations from the design, with JSON Schemas for model output
// and validators that enforce them where they are produced.
import { NOTE_NAMES, pitchClass, WAVES } from './msk.js';

export const ENERGY = ['low', 'medium', 'high'];
export const MODES = ['major', 'minor'];
export const DENSITY = ['sparser', 'keep', 'denser'];
export const METERS = ['4/4', '3/4', '6/8'];

// attributes: instruction record
export const attributesSchema = {
  type: 'object',
  properties: {
    genre: { type: 'string' },
    mood: { type: 'string' },
    tempo_bpm: { type: 'integer', minimum: 40, maximum: 220 },
    key: { type: 'string', enum: NOTE_NAMES },
    mode: { type: 'string', enum: MODES },
    energy: { type: 'string', enum: ENERGY },
    instruments: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 },
    time_signature: { type: 'string', enum: METERS },
    bars: { type: 'integer', minimum: 4, maximum: 64 },
  },
  required: ['genre', 'mood', 'tempo_bpm', 'key', 'mode', 'energy', 'instruments', 'time_signature', 'bars'],
};

// guidance*: artifact language collection
export const guidanceSchema = {
  type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 6,
};

export function validateAttributes(a) {
  if (!a || typeof a !== 'object') throw new Error('attributes must be an object');
  const errs = [];
  const out = {};
  out.genre = String(a.genre ?? '').trim().slice(0, 60) || errs.push('genre is required');
  out.mood = String(a.mood ?? '').trim().slice(0, 60) || errs.push('mood is required');
  out.tempo_bpm = Math.round(Number(a.tempo_bpm));
  if (!(out.tempo_bpm >= 40 && out.tempo_bpm <= 220)) errs.push('tempo_bpm must be 40–220');
  try { out.key = NOTE_NAMES[pitchClass(String(a.key).trim())]; } catch { errs.push(`key must be one of ${NOTE_NAMES.join(' ')}`); }
  out.mode = MODES.includes(a.mode) ? a.mode : (errs.push('mode must be major or minor'), null);
  out.energy = ENERGY.includes(a.energy) ? a.energy : (errs.push('energy must be low, medium or high'), null);
  const inst = Array.isArray(a.instruments) ? a.instruments : String(a.instruments ?? '').split(',');
  out.instruments = inst.map((s) => String(s).trim().toLowerCase()).filter(Boolean).slice(0, 6);
  if (!out.instruments.length) errs.push('at least one instrument is required');
  out.time_signature = METERS.includes(a.time_signature) ? a.time_signature : (errs.push(`time_signature must be one of ${METERS.join(', ')}`), null);
  out.bars = Math.round(Number(a.bars));
  if (!(out.bars >= 4 && out.bars <= 64)) errs.push('bars must be 4–64');
  if (errs.length) throw new Error(`Invalid attributes: ${errs.join('; ')}`);
  return out;
}

export function validateGuidance(g) {
  if (!Array.isArray(g)) throw new Error('guidance must be a list');
  const out = g.map((s) => String(s).trim()).filter(Boolean).map((s) => s.slice(0, 240));
  if (out.length < 1) throw new Error('guidance must contain at least one item');
  return out.slice(0, 6);
}

// refinement_rules: instruction record
export function rulesSchema(trackNames) {
  return {
    type: 'object',
    properties: {
      tempo_bpm: { type: 'integer', minimum: 40, maximum: 220 },
      transpose_semitones: { type: 'integer', minimum: -11, maximum: 11 },
      mode: { type: 'string', enum: MODES },
      instruments: {
        type: 'object',
        description: `Map from existing track name (${trackNames.join(', ')}) to a waveform: ${WAVES.join(', ')} (drums only for drum tracks).`,
        additionalProperties: { type: 'string', enum: WAVES },
      },
      velocity_scale: { type: 'number', minimum: 0.3, maximum: 1.6 },
      density: { type: 'string', enum: DENSITY },
      repeat: { type: 'integer', minimum: 1, maximum: 8 },
      drop_tracks: { type: 'array', items: { type: 'string', enum: trackNames } },
      rationale: { type: 'string' },
    },
    required: ['tempo_bpm', 'transpose_semitones', 'mode', 'instruments', 'velocity_scale', 'density', 'repeat', 'drop_tracks', 'rationale'],
  };
}

export function validateRules(r, trackNames) {
  if (!r || typeof r !== 'object') throw new Error('refinement_rules must be an object');
  const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
  const instruments = {};
  for (const [k, v] of Object.entries(r.instruments || {})) {
    if (trackNames.includes(k) && WAVES.includes(v)) instruments[k] = v;
  }
  const drop = (Array.isArray(r.drop_tracks) ? r.drop_tracks : []).filter((t) => trackNames.includes(t));
  return {
    tempo_bpm: Math.round(clamp(r.tempo_bpm, 40, 220, 100)),
    transpose_semitones: Math.round(clamp(r.transpose_semitones, -11, 11, 0)),
    mode: MODES.includes(r.mode) ? r.mode : 'major',
    instruments,
    velocity_scale: clamp(r.velocity_scale, 0.3, 1.6, 1),
    density: DENSITY.includes(r.density) ? r.density : 'keep',
    repeat: Math.round(clamp(r.repeat, 1, 8, 1)),
    drop_tracks: drop.length < trackNames.length ? drop : [],
    rationale: String(r.rationale ?? '').slice(0, 1500),
  };
}
