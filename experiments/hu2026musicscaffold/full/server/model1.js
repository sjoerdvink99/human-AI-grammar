// @ts-check
// model_1 — language model. Three operations, one prompt each:
//   expand   (process 1): intent + music_patterns → attributes + guidance
//   generate (process 2/3): attributes (+ previous guidance) → guidance with reflective questions
//   generate (process 1/2/3): attributes + guidance + matched_pattern → refinement_rules
import { callModel } from './llm.js';
import {
  ATTRIBUTES_JSON_SCHEMA, GUIDANCE_JSON_SCHEMA, INSTRUMENTS, KEYS, MODES,
  normalizeAttributes, normalizeGuidance, normalizeRules,
} from './schema.js';

const PERSONA = `You are a friendly music mentor inside a music-making app for adolescents (ages 12–18).
Use short, concrete, encouraging sentences a teenager understands. Explain music ideas with everyday comparisons.
Never write lyrics, never reference copyrighted songs or artists by name, and keep everything age-appropriate.
Always answer with JSON that matches the provided schema exactly.`;

const patternCatalog = (patterns) =>
  patterns.map((p) => `- ${p.name} (${p.genre}, ${p.mode}, ${p.tempo} BPM, ${p.rhythm}, ${p.timeSignature}, energy ${p.energy})`).join('\n');

/**
 * model_1 expand: intent_1 + music_patterns_1 → attributes_1 + guidance_1
 * @param {string} intent
 * @param {import('./patterns.js').Pattern[]} patterns
 */
export async function expandIntent(intent, patterns) {
  if (typeof intent !== 'string' || intent.trim().length < 3) throw new Error('Please describe the music you want first.');
  const out = await callModel({
    label: 'model_1 expand',
    system: PERSONA,
    schema: {
      type: 'object',
      properties: { attributes: ATTRIBUTES_JSON_SCHEMA, guidance: GUIDANCE_JSON_SCHEMA },
      required: ['attributes', 'guidance'],
    },
    prompt: `A learner described the music they want to make:
"""${intent.trim().slice(0, 1200)}"""

Interpret this intention as editable musical attributes. Choose values that best express the described feeling,
situation, or style. The app's pattern library contains these styles (use them as a guide to what is possible):
${patternCatalog(patterns)}

Rules:
- "title": a short, fun working title (max 5 words).
- "mood": one or two words.
- "instruments": 2–4 of ${INSTRUMENTS.join(', ')}; include "drums" unless the piece should be very calm.
- "bars": 8 unless the learner asks for something very short.

Then write "guidance": one item for each of genre, mood, tempo, key, mode, rhythm, instruments and energy, in that order.
Each item has "explanation" (1–2 sentences: why this value fits the learner's description and what it does to the sound)
and "question" (one reflective question that helps the learner think about whether they want to change it).`,
  });
  return { attributes: normalizeAttributes(out.attributes), guidance: normalizeGuidance(out.guidance) };
}

/**
 * model_1 generate (guidance): attributes_2 (+ guidance_1 in process 2) → guidance_2
 * @param {import('./schema.js').Attributes} attributes
 * @param {import('./schema.js').Guidance[] | null} previousGuidance
 */
export async function generateGuidance(attributes, previousGuidance = null) {
  const prev = previousGuidance?.length
    ? `The guidance the learner saw before their change was:
${previousGuidance.map((g) => `- [${g.attribute}] ${g.explanation} (Q: ${g.question})`).join('\n')}

Compare the new attributes with what that guidance described. Start with an "overall" item that names what the learner
changed and how it will change the sound. Then update the items for the attributes that changed, and keep short items for the rest.`
    : `Start with an "overall" item that summarizes the musical plan, then one item for each of genre, mood, tempo, key,
mode, rhythm, instruments and energy.`;
  const out = await callModel({
    label: 'model_1 generate guidance',
    system: PERSONA,
    schema: { type: 'object', properties: { guidance: GUIDANCE_JSON_SCHEMA }, required: ['guidance'] },
    prompt: `The learner's current musical attributes are:
${JSON.stringify(attributes, null, 2)}

${prev}

Each item has "explanation" (1–2 sentences about what this choice does musically) and "question" (one reflective question
that makes the learner listen critically or consider an alternative, e.g. "Does the faster tempo still feel calm to you?").`,
  });
  return normalizeGuidance(out.guidance);
}

/**
 * model_1 generate (rules): attributes + guidance + matched_pattern → refinement_rules
 * @param {import('./schema.js').Attributes} attributes
 * @param {import('./schema.js').Guidance[]} guidance
 * @param {import('./patterns.js').Pattern} matched
 */
export async function generateRefinementRules(attributes, guidance, matched) {
  const melodic = INSTRUMENTS.filter((i) => i !== 'drums');
  const out = await callModel({
    label: 'model_1 generate rules',
    system: `${PERSONA}\nIn this task you act as an arranger who adapts a stored music pattern to the learner's attributes.`,
    schema: {
      type: 'object',
      properties: {
        transposeTo: { type: 'string', enum: KEYS },
        mode: { type: 'string', enum: MODES },
        tempo: { type: 'integer', minimum: 60, maximum: 180 },
        swing: { type: 'number', minimum: 0, maximum: 0.5 },
        voicing: { type: 'string', enum: ['triads', 'sevenths', 'power', 'open'] },
        melodyDensity: { type: 'string', enum: ['sparse', 'normal', 'busy'] },
        melodyOctave: { type: 'integer', minimum: 4, maximum: 6 },
        drumIntensity: { type: 'string', enum: ['none', 'light', 'medium', 'heavy'] },
        bars: { type: 'integer', enum: [4, 8] },
        trackInstruments: {
          type: 'object',
          properties: {
            melody: { type: 'string', enum: melodic }, chords: { type: 'string', enum: melodic },
            bass: { type: 'string', enum: melodic }, drums: { type: 'boolean' },
          },
          required: ['melody', 'chords', 'bass', 'drums'],
        },
        rationale: { type: 'array', items: { type: 'string' } },
      },
      required: ['transposeTo', 'mode', 'tempo', 'swing', 'voicing', 'melodyDensity', 'melodyOctave', 'drumIntensity', 'bars', 'trackInstruments', 'rationale'],
    },
    prompt: `Learner's attributes:
${JSON.stringify(attributes, null, 2)}

Guidance the learner has been given:
${guidance.map((g) => `- [${g.attribute}] ${g.explanation}`).join('\n')}

Matched pattern from the library (symbolic DSL; chords are roman numerals per bar, melody is [scaleDegree, startBeat, durationBeats]):
${JSON.stringify(matched)}

Decide the music-theory adjustments that turn this pattern into a sketch matching the attributes:
- transposeTo / mode / tempo should normally equal the learner's key, mode and tempo.
- swing: 0 for straight feels, 0.2–0.4 for swing.
- voicing: triads (simple), sevenths (jazzy, dreamy), power (rock), open (wide, cinematic).
- melodyDensity: sparse for calm/low energy, busy for high energy.
- drumIntensity follows energy; "none" or drums=false if the learner did not choose drums.
- trackInstruments: map the learner's instruments to the melody, chords and bass parts.
- rationale: 2–5 short sentences a teenager can read, each explaining one adjustment.`,
  });
  return normalizeRules(out, attributes);
}
