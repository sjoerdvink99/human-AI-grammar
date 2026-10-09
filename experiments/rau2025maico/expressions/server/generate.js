// [model generate]~ : primer + sampling_settings -> monophonic_samples_1
// followed (process 1 only) by [tool modify] -> monophonic_samples_2.
import { callModel } from './model.js';
import { parseMelody, validateSamples, pitchName } from '../public/shared/music.js';

export const DEFAULT_SETTINGS = {
  count: 12, steps: 32, temperature: 1.0, low: 55, high: 84, key: 'any',
};

export function normalizeSettings(s = {}) {
  const n = { ...DEFAULT_SETTINGS, ...s };
  const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    count: Math.round(clamp(n.count, 1, 40, 12)),
    steps: Math.round(clamp(n.steps, 8, 128, 32)),
    temperature: clamp(n.temperature, 0.1, 2, 1),
    low: Math.round(clamp(n.low, 24, 108, 55)),
    high: Math.round(clamp(n.high, 24, 108, 84)),
    key: String(n.key || 'any').slice(0, 40),
  };
}

const SYSTEM = `You are a melody sampler, a generative model of monophonic music.
You continue a primer melody with new, varied continuations.
Notation: whitespace-separated events. A note is PITCH:DUR where PITCH is a note name with
octave (C4 = middle C, sharps as C#4, flats as Bb3) and DUR is an integer number of 16th-note
steps (1-16). A rest is R:DUR. One voice only, no chords.
Return only the JSON requested.`;

function temperatureHint(t) {
  if (t < 0.5) return 'very conservative: stay close to the primer\'s motifs, rhythms and scale; samples may be quite similar';
  if (t < 0.9) return 'mostly conservative with small variations';
  if (t < 1.3) return 'balanced: idiomatic but clearly different from each other';
  if (t < 1.7) return 'adventurous: surprising intervals, rhythms and modulations';
  return 'wild: highly diverse, unconventional, sometimes erratic';
}

export function buildPrompt(primer, s) {
  const p = parseMelody(primer);
  return `Primer melody (${p.length} steps):
${primer.trim()}

Sampling settings:
- COUNT=${s.count} independent samples
- each continuation lasts about ${s.steps} sixteenth-note steps (sum of DUR values ≈ ${s.steps})
- pitch range ${pitchName(s.low)} to ${pitchName(s.high)}
- key/scale: ${s.key === 'any' ? 'follow the primer' : s.key}
- temperature ${s.temperature.toFixed(2)}: ${temperatureHint(s.temperature)}

Write ${s.count} continuations that start right after the primer's last event. Do not repeat the primer itself.`;
}

const SCHEMA = {
  type: 'object',
  properties: {
    samples: {
      type: 'array',
      items: {
        type: 'object',
        properties: { notes: { type: 'string', description: 'continuation in the notation' } },
        required: ['notes'],
      },
    },
  },
  required: ['samples'],
};

/**
 * @returns {Promise<{raw:string[], samples:{text,notes}[], dropped:object[], settings:object}>}
 */
export async function generateSamples(primer, settingsIn, { validate = true } = {}) {
  const settings = normalizeSettings(settingsIn);
  if (settings.low > settings.high) [settings.low, settings.high] = [settings.high, settings.low];
  const parsed = parseMelody(primer);
  if (!parsed.notes.length) throw new Error('Primer has no parseable notes');
  if (parsed.errors.length) throw new Error(`Primer has invalid tokens: ${parsed.errors.join(' ')}`);
  const out = await callModel({ system: SYSTEM, prompt: buildPrompt(primer, settings), schema: SCHEMA });
  const raw = (Array.isArray(out?.samples) ? out.samples : [])
    .map(x => (typeof x === 'string' ? x : x?.notes))
    .filter(x => typeof x === 'string');
  if (!raw.length) throw new Error('Model returned no samples');
  // monophonic_samples_1 are the raw strings; [tool modify] yields _2.
  // Process 6 has no tool-modify step: only parsing is applied there.
  const res = validateSamples(primer, raw, validate ? settings : { steps: 10000, low: 0, high: 127 });
  return { raw, settings, ...res };
}
