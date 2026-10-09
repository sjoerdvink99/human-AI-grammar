// @ts-check
// model_3 generate — "large music model": attributes_1 + symbolic_sketch_1 (+ confirmation_1) → music_1 (full song audio).
//
// No audio-generation model is available in this environment, so generateMusic is implemented as:
//   1. callModel() composes a full-song arrangement (sections, chords, melodies, dynamics) that develops the sketch;
//   2. the arrangement is rendered to audio with the deterministic synthesizer.
// Replace generateMusic's body with a text-to-music model call to swap in a real music model; callers only use its result.
import { randomUUID } from 'node:crypto';
import { callModel } from './llm.js';
import { saveMedia } from './storage.js';
import { pianoRollSvg, renderWav, writeMidi } from './synth.js';
import { parseNumeral, NOTE_NAMES } from './theory.js';
import { buildBass, buildChords, buildDrums, buildLayer, buildMelody, DRUM_PITCH } from './tool1-refine.js';

const SECTION_NAMES = ['intro', 'verse', 'pre-chorus', 'chorus', 'bridge', 'outro'];

/** Recover a one-bar drum grid from the sketch's drum track, so the full song keeps the sketch's groove. */
export function drumGridFromSketch(sketch) {
  const steps = sketch.beatsPerBar * 4;
  const grid = { kick: Array(steps).fill('.'), snare: Array(steps).fill('.'), hat: Array(steps).fill('.') };
  const drums = sketch.tracks.find((t) => t.instrument === 'drums');
  for (const n of drums?.notes || []) {
    if (n.start >= sketch.beatsPerBar) continue;
    const i = Math.round(n.start * 4) % steps;
    const part = n.pitch === DRUM_PITCH.kick ? 'kick' : n.pitch === DRUM_PITCH.snare ? 'snare' : n.pitch === DRUM_PITCH.hat ? 'hat' : null;
    if (part) grid[part][i] = n.vel > 105 ? 'o' : 'x';
  }
  return { kick: grid.kick.join(''), snare: grid.snare.join(''), hat: grid.hat.join('') };
}

const isNumeral = (c) => { try { parseNumeral(c); return true; } catch { return false; } };

/**
 * Validate the model's arrangement; repair what can be repaired and fall back to the sketch where needed.
 * @param {any} arr
 * @param {import('./tool1-refine.js').Score} sketch
 */
export function validateArrangement(arr, sketch) {
  const bpb = sketch.beatsPerBar;
  const sections = (Array.isArray(arr?.sections) ? arr.sections : []).slice(0, 10).map((s) => {
    const bars = Math.max(2, Math.min(8, Math.round(Number(s.bars) || 4)));
    const chords = (Array.isArray(s.chords) ? s.chords : []).filter((c) => typeof c === 'string' && isNumeral(c));
    const melody = (Array.isArray(s.melody) ? s.melody : [])
      .filter((n) => Array.isArray(n) && n.length === 3 && n.every((x) => typeof x === 'number'))
      .filter(([d, st, du]) => d !== 0 && d >= -7 && d <= 14 && st >= 0 && st < bars * bpb && du > 0 && du <= 4);
    return {
      name: SECTION_NAMES.includes(s.name) ? s.name : 'verse',
      bars,
      chords: chords.length ? chords : sketch.chordsPerBar.slice(0, 4),
      melody,
      energy: Math.max(1, Math.min(5, Math.round(Number(s.energy) || 3))),
      bassStyle: ['root', 'root-fifth', 'octave', 'walking', 'syncopated'].includes(s.bassStyle) ? s.bassStyle : 'root-fifth',
      voicing: ['triads', 'sevenths', 'power', 'open'].includes(s.voicing) ? s.voicing : 'triads',
      drums: ['none', 'light', 'medium', 'heavy'].includes(s.drums) ? s.drums : 'medium',
      melodyOn: s.melodyOn !== false,
    };
  });
  if (sections.length < 3) throw new Error('the music model returned too few sections');
  const total = sections.reduce((a, s) => a + s.bars, 0);
  if (total > 64) throw new Error('the music model returned a song that is too long');
  return sections;
}

/**
 * Render a validated arrangement to a full score.
 * @param {ReturnType<typeof validateArrangement>} sections
 * @param {import('./schema.js').Attributes} attributes
 * @param {import('./tool1-refine.js').Score} sketch
 * @returns {import('./tool1-refine.js').Score}
 */
export function renderArrangement(sections, attributes, sketch) {
  const bpb = sketch.beatsPerBar;
  const swing = attributes.rhythm === 'swing' ? 0.25 : 0;
  const melodyTrack = sketch.tracks.find((t) => t.name === 'Melody');
  const chordTrack = sketch.tracks.find((t) => t.name === 'Chords');
  const bassTrack = sketch.tracks.find((t) => t.name === 'Bass');
  const hasDrums = sketch.tracks.some((t) => t.instrument === 'drums');
  const grid = drumGridFromSketch(sketch);
  const tracks = {
    Melody: { name: 'Melody', instrument: melodyTrack?.instrument || 'piano', notes: [] },
    Chords: { name: 'Chords', instrument: chordTrack?.instrument || 'piano', notes: [] },
    Bass: { name: 'Bass', instrument: bassTrack?.instrument || 'bass', notes: [] },
    Drums: { name: 'Drums', instrument: 'drums', notes: [] },
  };
  const layers = sketch.tracks.filter((t) => t.name.startsWith('Layer')).map((t) => ({ name: t.name, instrument: t.instrument, notes: [] }));
  const melodyOctave = melodyTrack?.notes.length ? Math.floor(melodyTrack.notes[0].pitch / 12) - 1 : 5;
  const out = [];
  const chordsPerBar = [];
  let bar = 0;
  for (const s of sections) {
    const offset = bar * bpb;
    const shift = (notes) => notes.map((n) => ({ ...n, start: n.start + offset }));
    const dyn = 0.6 + s.energy * 0.1;
    if (s.melodyOn && s.melody.length) {
      tracks.Melody.notes.push(...shift(buildMelody({ melody: s.melody, phraseBars: s.bars, fromBpb: bpb, bpb, bars: s.bars, key: attributes.key, mode: attributes.mode, octave: melodyOctave, swing, endOnTonic: s.name === 'outro', vel: Math.round(95 * dyn) })));
    }
    tracks.Chords.notes.push(...shift(buildChords({ chords: s.chords, bars: s.bars, bpb, key: attributes.key, mode: attributes.mode, convertMode: null, voicing: s.voicing, rhythm: attributes.rhythm, energy: s.energy, swing, vel: Math.round(66 * dyn) })));
    if (s.name !== 'intro' || s.energy >= 3) tracks.Bass.notes.push(...shift(buildBass({ chords: s.chords, bars: s.bars, bpb, key: attributes.key, convertMode: null, style: s.bassStyle, swing, vel: Math.round(90 * dyn) })));
    for (const layer of layers) layer.notes.push(...shift(buildLayer({ chords: s.chords, bars: s.bars, bpb, key: attributes.key, convertMode: null })));
    if (hasDrums) tracks.Drums.notes.push(...shift(buildDrums({ drums: grid, bars: s.bars, bpb, intensity: s.drums, swing })));
    out.push({ name: s.name, startBar: bar, bars: s.bars });
    for (let i = 0; i < s.bars; i++) chordsPerBar.push(s.chords[i % s.chords.length]);
    bar += s.bars;
  }
  return {
    title: attributes.title, tempo: attributes.tempo, timeSignature: attributes.timeSignature, beatsPerBar: bpb,
    key: attributes.key, mode: attributes.mode, bars: bar, chordsPerBar, sections: out,
    tracks: [...Object.values(tracks), ...layers].filter((t) => t.notes.length),
  };
}

const describeSketch = (sketch) => {
  const melody = sketch.tracks.find((t) => t.name === 'Melody');
  const notes = (melody?.notes || []).map((n) => `${NOTE_NAMES[n.pitch % 12]}@${n.start}/${n.dur}`).join(' ');
  return `Key ${sketch.key} ${sketch.mode}, ${sketch.timeSignature}, ${sketch.tempo} BPM, ${sketch.bars} bars.
Chords per bar: ${sketch.chordsPerBar.join(' | ')}
Melody (note@startBeat/durationBeats): ${notes}
Tracks: ${sketch.tracks.map((t) => `${t.name}=${t.instrument}`).join(', ')}`;
};

/**
 * model_3 generate.
 * @param {import('./schema.js').Attributes} attributes
 * @param {import('./tool1-refine.js').Score} sketch
 * @param {string} confirmation must be "confirm" (the learner's go-ahead)
 */
export async function generateMusic(attributes, sketch, confirmation) {
  if (confirmation !== 'confirm') throw new Error('The full song is only generated after the learner confirms the plan.');
  const bpb = sketch.beatsPerBar;
  const arrangement = await callModel({
    label: 'model_3 generate',
    system: `You are a music generation model that develops a short sketch into a complete instrumental song.
You write symbolic music: chords are roman numerals relative to the key (upper case = major, lower = minor, "°" = diminished,
"b" prefix = flattened degree, "7" = dominant/minor seventh, "M7" = major seventh). Melodies are [scaleDegree, startBeat, durationBeats]
with scale degrees 1..7 (8..14 one octave up, -1..-7 one octave down); startBeat counts quarter-note beats from the start of the section.
Answer only with JSON matching the schema.`,
    schema: {
      type: 'object',
      properties: {
        sections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', enum: SECTION_NAMES },
              bars: { type: 'integer', minimum: 2, maximum: 8 },
              chords: { type: 'array', items: { type: 'string' } },
              melody: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } },
              melodyOn: { type: 'boolean' },
              energy: { type: 'integer', minimum: 1, maximum: 5 },
              bassStyle: { type: 'string', enum: ['root', 'root-fifth', 'octave', 'walking', 'syncopated'] },
              voicing: { type: 'string', enum: ['triads', 'sevenths', 'power', 'open'] },
              drums: { type: 'string', enum: ['none', 'light', 'medium', 'heavy'] },
            },
            required: ['name', 'bars', 'chords', 'melody', 'melodyOn', 'energy', 'bassStyle', 'voicing', 'drums'],
          },
        },
      },
      required: ['sections'],
    },
    prompt: `Musical plan confirmed by the learner:
${JSON.stringify(attributes, null, 2)}

The learner's sketch:
${describeSketch(sketch)}

Write a complete song of 5–7 sections (for example intro, verse, chorus, verse, chorus, bridge, outro), 28–48 bars in total.
- Keep the sketch's chord progression and melody as the core idea (the chorus should clearly reuse the sketch melody),
  and develop it: vary the verse melody, contrast the bridge, build energy into the chorus, and resolve in the outro.
- Stay in ${attributes.key} ${attributes.mode}: ${attributes.mode === 'minor' ? 'use minor-key numerals such as i, iv, v, bIII, bVI, bVII (V7 is fine for tension)' : 'use major-key numerals such as I, ii, iii, IV, V, vi'}.
- Each section's melody must fit inside its bars (${bpb} beats per bar), and chords has one numeral per bar (it repeats if shorter).
- Match the energy curve to the learner's energy level (${attributes.energy}/5), mood "${attributes.mood}" and genre ${attributes.genre}.`,
  });
  const sections = validateArrangement(arrangement, sketch);
  const score = renderArrangement(sections, attributes, sketch);
  const id = `song-${randomUUID().slice(0, 8)}`;
  const audioUrl = await saveMedia(`${id}.wav`, renderWav(score));
  const midiUrl = await saveMedia(`${id}.mid`, writeMidi(score));
  return {
    id, audioUrl, midiUrl, score, sections: score.sections,
    seconds: Math.round((score.bars * bpb * 60) / score.tempo),
    visual: pianoRollSvg(score, 1200),
    producedBy: 'language-model arranger + built-in synthesizer (stand-in for a large music model)',
  };
}
