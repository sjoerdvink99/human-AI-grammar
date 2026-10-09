// [model ...] steps of the design: one prompt per operation, built only from the representations
// in the preceding state. Every call goes through callModel().
import { callModel } from './model.js';
import {
  FEATURE_SPEC, TYPOLOGIES, ROOM_TYPES, ITEM_KINDS, validateBrief, validateFeatures, validateTypology,
  validateRooms, validateItems, validateMoodImages, boundsOf,
} from './schemas.js';
import { planToSvg } from '../public/shared/plan-svg.js';

const featureSchema = Object.entries(FEATURE_SPEC).map(([k, s]) => `  "${k}": number (${s.min}–${s.max}${s.unit ? ' ' + s.unit : ''}; ${s.desc}${s.int ? '; integer' : ''})`).join(',\n');
const J = (x) => JSON.stringify(x);
const section = (label, value) => (value == null ? '' : `\n${label}: ${typeof value === 'string' ? value : J(value)}`);

/** P1 [model_6 expand]~ r1_1 → r1_2 */
export function expandBrief(brief) {
  const prompt = `Expand this design brief for a house. Keep every value the client gave, fill in missing fields with sensible values,
list all rooms needed (one entry per room, e.g. "bedroom 1", "bedroom 2"), and add useful requirements to "notes".
Reply ONLY with a JSON object with fields: title (string), occupants (integer), siteWidth (metres), siteDepth (metres),
rooms (array of strings), style (string), budget (string), notes (string).${section('Brief', brief)}`;
  return callModel('model_6', prompt, { json: true, validate: validateBrief });
}

/** P2 [model_7 generate]~ r1 → r2* */
export function generateMoodImages(brief) {
  const prompt = `Create 3 mood/inspiration images for this house design brief, as simple, evocative abstract SVG illustrations
(e.g. a facade impression, a material/colour palette, an interior atmosphere). Each SVG: viewBox="0 0 300 200", only shapes,
gradients and at most a few words of text; no scripts, no external images.
Reply ONLY with JSON: {"images":[{"title": string, "svg": "<svg ...>...</svg>"}]}.${section('Brief', brief)}`;
  return callModel('model_7', prompt, { json: true, validate: validateMoodImages });
}

/** P3/P4/P10 [model_1 extract] spatial (r3 footprint or r8 plan) → r4 numeric */
export function extractFeatures({ footprint, plan, brief }) {
  const subject = plan
    ? `Floor plan (metres): footprint ${J(plan.footprint)}, rooms ${J(plan.rooms.map(({ name, type, x, y, w, h }) => ({ name, type, x, y, w, h })))}`
    : `Building footprint polygon (metres, in drawing order): ${J(footprint)}`;
  const prompt = `You are a spatial feature extractor. Measure the features of the spatial layout below.
For a bare footprint, estimate openness, privacy and roomCount from its shape${brief ? ' and the brief' : ''}.
Reply ONLY with JSON:
{
${featureSchema}
}
${subject}${section('Brief', brief)}`;
  return callModel('model_1', prompt, { json: true, validate: validateFeatures });
}

/** P3/P4/P10 [model_2 assign] spatial + r4 → r5 label categorical (classifier role) */
export function assignTypology({ footprint, plan, features, brief }) {
  const subject = plan ? `Plan footprint: ${J(plan.footprint)}; rooms: ${J(plan.rooms.map(({ type, x, y, w, h }) => ({ type, x, y, w, h })))}` : `Footprint: ${J(footprint)}`;
  const prompt = `Classify the layout typology of this house. Choose exactly one of: ${TYPOLOGIES.join(', ')}.
Reply ONLY with JSON: {"typology": one of the values, "reason": one short sentence}.
${subject}${section('Features', features)}${section('Brief', brief)}`;
  return callModel('model_2', prompt, { json: true, validate: validateTypology });
}

/** P6 [model_6 assign] r14 + r4_2 (+ r1) → r5_2 (general LM, different prompt from model_2) */
export function assignTypologyFromProgram({ program, features, brief }) {
  const prompt = `Read this spatial program and the blended precedent features, and decide which layout typology the house should have.
Choose exactly one of: ${TYPOLOGIES.join(', ')}.
Reply ONLY with JSON: {"typology": one of the values, "reason": one short sentence}.
${section('Spatial program', program)}${section('Precedent features', features)}${section('Brief', brief)}`;
  return callModel('model_6', prompt, { json: true, validate: validateTypology });
}

/** P3/P6/P7 [model_3 generate] → r6 rooms (spatial) */
export function generateRooms({ brief, footprint, features, typology, program }) {
  let bounds;
  if (footprint) bounds = boundsOf(footprint);
  else {
    const w = brief?.siteWidth || Math.sqrt((features?.area || 120) * (features?.aspectRatio || 1.5)) + 2;
    const d = brief?.siteDepth || (features?.area || 120) / Math.max(1, w - 2) + 2;
    bounds = { minX: 0, minY: 0, maxX: Math.round(w), maxY: Math.round(d) };
  }
  const prompt = `You are an architect zoning rooms on a plan. Produce axis-aligned rectangular rooms (metres, origin top-left, x right, y down)
that tile the ${footprint ? 'footprint polygon' : 'site'} without overlapping, follow the layout typology and match the target features.
${footprint ? 'Every room must lie inside the footprint polygon.' : `Stay within x 0–${bounds.maxX}, y 0–${bounds.maxY}.`}
Include a hall/circulation room where needed. Room "type" must be one of: ${ROOM_TYPES.join(', ')}.
Reply ONLY with JSON: {"rooms":[{"name": string, "type": string, "x": number, "y": number, "w": number, "h": number}]}.
${section('Footprint polygon', footprint)}${section('Bounds', bounds)}${section('Layout typology', typology)}${section('Target features', features)}${section('Spatial program', program)}${section('Brief', brief)}`;
  return callModel('model_3', prompt, { json: true, validate: (v) => validateRooms(v, bounds) });
}

/** P3/P6/P7 [model_4 generate] r6 (+ context) → r7 furnishing (spatial) */
export function generateFurnishing({ brief, footprint, rooms, features, typology, program }) {
  const bounds = boundsOf(rooms.flatMap((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }]));
  const prompt = `Place doors, windows and key furniture in these rooms (metres, origin top-left, x right, y down).
Doors and windows sit on room edges as thin rectangles (thickness 0.2). Furniture must lie inside its room and not overlap.
"kind" must be one of: ${ITEM_KINDS.join(', ')}. "room" is the room name.
Reply ONLY with JSON: {"items":[{"kind": string, "room": string, "x": number, "y": number, "w": number, "h": number}]}.
${section('Rooms', rooms.map(({ name, type, x, y, w, h }) => ({ name, type, x, y, w, h })))}${section('Footprint', footprint)}${section('Layout typology', typology)}${section('Features', features)}${section('Spatial program', program)}${section('Brief', brief)}`;
  return callModel('model_4', prompt, { json: true, validate: (v) => validateItems(v, bounds) });
}

/** P4/P10 [model_6 generate]~ r10 (multimodal) → r11 / r19 language */
export function describePlan(r10) {
  const prompt = `${r10.text}\n\nThe plan drawing (SVG):\n${r10.planSvg}`;
  return callModel('model_6', prompt);
}

/** P5 [model_6 generate]~ r13 → r14 language */
export function writeProgram(r13) {
  return callModel('model_6', r13);
}

/** P6 [model_5 translate] r14 language → r15 numeric (same feature space as r4) */
export function encodeProgram(program) {
  const prompt = `Translate this spatial program into a numeric feature vector describing the house it implies.
Reply ONLY with JSON:
{
${featureSchema}
}${section('Spatial program', program)}`;
  return callModel('model_5', prompt, { json: true, validate: validateFeatures });
}

export { planToSvg };
