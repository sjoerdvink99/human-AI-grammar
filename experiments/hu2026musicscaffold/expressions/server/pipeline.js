// Model steps of System X. Each function is one [model op] from the design,
// with a prompt built only from the representations in the preceding state.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { callModel } from './model.js';
import { loadPatterns, getPattern } from './patterns.js';
import { parseMsk, totalBeats, beatsPerBar, WAVES } from './msk.js';
import {
  attributesSchema, guidanceSchema, validateAttributes, validateGuidance, rulesSchema, validateRules,
} from './schemas.js';
import { renderSamples, encodeWav } from './synth.js';
import { AUDIO_DIR } from './library.js';
import { mkdirSync } from 'node:fs';

const MSK_GUIDE = `MSK syntax:
@name <id>   @tags <words>   @tempo <bpm>   @key <C..B, sharps only>   @mode major|minor   @meter 4/4|3/4|6/8
track <name> wave=<sine|triangle|square|sawtooth|drums> vel=<0..1>: <tokens>
Tokens: PITCH:DUR (e.g. E4:1), chords [C4,E4,G4]:2, rests r:1, drum hits k:1 (kick) s:1 (snare) h:0.5 (hat) on wave=drums tracks only.
DUR is in quarter-note beats. "|" marks bar lines. Each track is one monophonic timeline (use chords for simultaneous notes).
Use sharps (C#, F#, A#), never flats.`;

const patternSummary = (p) => `- ${p.id}: tags [${p.meta.tags.join(' ')}], ${p.meta.tempo} BPM, ${p.meta.key} ${p.meta.mode}, ${p.meta.meter}, tracks: ${p.tracks.map((t) => `${t.name}(${t.wave})`).join(', ')}`;

// ---------------------------------------------------------------------------
// Process 1: [model_1 expand]~  intent + music_patterns* → attributes + guidance*
export async function expandIntent(intent) {
  const text = String(intent ?? '').trim();
  if (!text) throw new Error('intent is empty');
  const patterns = loadPatterns();
  const prompt = `A user describes the music they want:
"""${text.slice(0, 2000)}"""

The system can only sketch from this library of symbolic patterns (for context on what is achievable):
${patterns.map(patternSummary).join('\n')}

Expand the description into:
1. "attributes": precise musical attributes — genre, mood (a few words), tempo_bpm (integer), key (one of C C# D D# E F F# G G# A A# B), mode (major|minor), energy (low|medium|high), instruments (1–6 lowercase instrument names, e.g. piano, bass, drums, strings, synth, guitar, pad, lead), time_signature (4/4, 3/4 or 6/8), bars (integer 4–64, length of the piece).
2. "guidance": 3–6 short, concrete natural-language composition hints (structure, rhythm, harmony, texture) that a producer could follow to realise this music.
Infer sensible values for anything the user did not state.`;
  const schema = {
    type: 'object',
    properties: { attributes: attributesSchema, guidance: guidanceSchema },
    required: ['attributes', 'guidance'],
  };
  const out = await callModel('model_1', prompt, schema);
  return { attributes: validateAttributes(out.attributes), guidance: validateGuidance(out.guidance) };
}

// Processes 2 and 3: [model_1 generate]~  attributes_2 (+ guidance_1 | music_library*) → guidance_2*
export async function generateGuidance(attributes, { previousGuidance, library } = {}) {
  const attrs = validateAttributes(attributes);
  let context = '';
  if (previousGuidance?.length) {
    context += `\nGuidance written for the previous version of these attributes (revise it to fit the edited attributes; keep what still applies):\n${previousGuidance.map((g) => `- ${g}`).join('\n')}\n`;
  }
  if (library?.length) {
    context += `\nPreviously generated pieces in the music library and how well they aligned with their attributes (learn from misalignments):\n${library.slice(0, 5).map((e) => `- ${e.title}: ${JSON.stringify(e.attributes)} → ${e.alignment?.score}/${e.alignment?.total} aligned. ${String(e.alignment?.text || '').split('\n')[0]}`).join('\n')}\n`;
  }
  const prompt = `The user has edited the musical attributes for a piece:
${JSON.stringify(attrs, null, 2)}
${context}
Write 3–6 short, concrete natural-language composition hints (structure, rhythm, harmony, texture) that realise exactly these attributes. Return {"guidance": [...]}.`;
  const out = await callModel('model_1', prompt, {
    type: 'object', properties: { guidance: guidanceSchema }, required: ['guidance'],
  });
  return { guidance: validateGuidance(out.guidance) };
}

// [model_2 match]  attributes + guidance* + music_patterns* → matched_pattern
export async function matchPattern(attributes, guidance) {
  const attrs = validateAttributes(attributes);
  const patterns = loadPatterns();
  const ids = patterns.map((p) => p.id);
  const prompt = `Target music:
attributes: ${JSON.stringify(attrs)}
guidance:
${validateGuidance(guidance).map((g) => `- ${g}`).join('\n')}

Pattern library:
${patterns.map(patternSummary).join('\n')}

Choose the one pattern whose style, feel, meter and instrumentation are the closest starting point. Tempo and key can be changed later, so weigh genre, mood, rhythm, meter and instruments most. Return {"pattern_id", "reason"}.`;
  const out = await callModel('model_2', prompt, {
    type: 'object',
    properties: { pattern_id: { type: 'string', enum: ids }, reason: { type: 'string' } },
    required: ['pattern_id', 'reason'],
  });
  const p = getPattern(out.pattern_id);
  if (!p) throw new Error(`model_2 chose unknown pattern "${out.pattern_id}"`);
  return { id: p.id, source: p.source, reason: String(out.reason || '') };
}

// [model_1 generate]~  attributes + guidance* + matched_pattern → refinement_rules
export async function generateRules(attributes, guidance, matchedPattern) {
  const attrs = validateAttributes(attributes);
  const p = getPattern(matchedPattern?.id);
  if (!p) throw new Error('matched_pattern is missing or unknown');
  const score = parseMsk(p.source);
  const trackNames = score.tracks.map((t) => t.name);
  const bars = totalBeats(score) / beatsPerBar(score.meta);
  const prompt = `Turn this pattern into a sketch of the target music by writing refinement rules.

Target attributes: ${JSON.stringify(attrs)}
Guidance:
${validateGuidance(guidance).map((g) => `- ${g}`).join('\n')}

Matched pattern "${p.id}" (${bars} bars, ${score.meta.key} ${score.meta.mode}, ${score.meta.tempo} BPM, ${score.meta.meter}):
${p.source}

Rules are applied deterministically, in this order:
- drop_tracks: remove listed tracks (names: ${trackNames.join(', ')}).
- mode: convert between major and minor around the pattern's tonic (${score.meta.key}).
- transpose_semitones: shift all pitched notes (−11..11); the key moves with it. To land on the target key from ${score.meta.key}, choose the semitone distance (prefer the smaller of up/down).
- tempo_bpm: set the tempo.
- instruments: map a track name to a waveform (${WAVES.filter((w) => w !== 'drums').join(', ')} for pitched tracks; sine=soft/pure, triangle=mellow/keys, square=hollow/retro, sawtooth=bright/strings/synth).
- velocity_scale: loudness multiplier (0.3–1.6; low energy < 1, high energy > 1).
- density: sparser | keep | denser.
- repeat: loop the pattern N times (1–8) to approach the target length of ${attrs.bars} bars.
Explain briefly in "rationale".`;
  const out = await callModel('model_1', prompt, rulesSchema(trackNames));
  return validateRules(out, trackNames);
}

// Process 3: [model_3 generate]~  attributes + symbolic_sketch + sketch audio/visual
//   + music_patterns* + confirmation → music (audio)
// No audio model is available, so model_3 composes the full piece symbolically
// and the deterministic synthesizer renders it to audio.
export async function generateMusic(attributes, symbolicSketch, confirmation) {
  if (confirmation !== 'confirm') throw new Error('Music generation requires confirmation of the sketch');
  const attrs = validateAttributes(attributes);
  const sketch = parseMsk(symbolicSketch);
  const sketchBars = totalBeats(sketch) / beatsPerBar(sketch.meta);
  const patterns = loadPatterns();
  const basePrompt = `Compose the full piece from the confirmed sketch.

Target attributes: ${JSON.stringify(attrs)}
Confirmed sketch (${sketchBars} bars) in MSK:
${symbolicSketch}

Style references available in the pattern library: ${patterns.map((p) => `${p.id} [${p.meta.tags.slice(0, 3).join(' ')}]`).join('; ')}

${MSK_GUIDE}

Requirements:
- Keep the sketch's harmony, motifs, instrumentation (track names and waves) and feel recognisable, but develop it into a complete piece of about ${attrs.bars} bars with an intro, development/variation and an ending.
- Use @tempo ${attrs.tempo_bpm}, @key ${attrs.key}, @mode ${attrs.mode}, @meter ${attrs.time_signature}.
- Every track must span the whole piece (pad with rests). Include tracks for: ${attrs.instruments.join(', ')}.
Return {"title", "msk"}.`;
  let prompt = basePrompt;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel('model_3', prompt, {
      type: 'object',
      properties: { title: { type: 'string' }, msk: { type: 'string' } },
      required: ['title', 'msk'],
    });
    try {
      const score = parseMsk(out.msk);
      const samples = renderSamples(score);
      const id = randomUUID().slice(0, 8);
      mkdirSync(AUDIO_DIR, { recursive: true });
      writeFileSync(join(AUDIO_DIR, `${id}.wav`), encodeWav(samples));
      return { id, title: String(out.title || '').slice(0, 80), msk: out.msk, audio_url: `/audio/${id}.wav` };
    } catch (e) {
      lastErr = e;
      prompt = `${basePrompt}\n\nYour previous answer was invalid MSK: ${e.message}. Fix it.`;
    }
  }
  throw new Error(`model_3 produced invalid music: ${lastErr.message}`);
}
