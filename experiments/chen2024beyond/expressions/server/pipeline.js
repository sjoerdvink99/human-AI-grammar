// Model steps of System X. One prompt per operation, built only from the
// representations in the state that precedes the step.
import { callModel } from './model.js';
import { preservesNumber } from '../shared/tools.js';

const num = { type: 'number' };
const str = { type: 'string' };

const OBJECT_FIELDS = {
  object: str, description: str, dimension: str,
  target_label: str, target_value: num, target_unit: str,
  object_value: num, object_unit: str,
};

/** @param {Record<string, any>} props */
const objSchema = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const listSchema = (key, item) => objSchema({ [key]: { type: 'array', items: item } });

/** @param {any} o */
function validObject(o) {
  return o && typeof o.object === 'string' && o.object.trim() &&
    typeof o.dimension === 'string' && Number.isFinite(o.target_value) && Number.isFinite(o.object_value) &&
    o.object_value > 0 && o.target_value > 0;
}

/**
 * P1.2 [model_1 generate]~ : analogy_prompt_1 -> analogy_objects_1*
 * @param {string} analogyPrompt
 */
export async function generateAnalogyObjects(analogyPrompt) {
  const prompt =
    `${analogyPrompt}\n\n` +
    'For each reference object return: object (short noun phrase with article, e.g. "a tennis court"), ' +
    'description (one sentence why it is familiar), dimension (the shared measurable dimension, e.g. "area"), ' +
    'target_label (short noun phrase for the quantity from the data sentence, e.g. "the forest lost in 2022"), ' +
    'target_value and target_unit (the quantity from the data sentence), object_value and object_unit (the typical value of one object).';
  const out = await callModel({ role: 'model_1', prompt, schema: listSchema('objects', objSchema(OBJECT_FIELDS)) });
  const objects = (out.objects || []).filter(validObject).map((o, i) => ({ ...o, id: `a${i + 1}` }));
  if (!objects.length) throw new Error('The model returned no usable analogy objects.');
  return objects;
}

/**
 * P1.3 [model_1 modify]~ : analogy_objects_1* -> analogy_objects_2*
 * Fact-checks each object's typical value and rates its familiarity.
 * @param {any[]} objects
 */
export async function verifyAnalogyObjects(objects) {
  const prompt =
    'Fact-check these analogy reference objects. For each one, correct object_value/object_unit if the typical value is wrong, ' +
    'and correct target_value/target_unit if they misread the data. Add familiarity (integer 1–5: how easily the audience can picture the object) ' +
    'and source_note (a few words on where the typical value comes from). Keep the same id and order.\n\n' +
    JSON.stringify(objects, null, 1);
  const schema = listSchema('objects', objSchema({ id: str, ...OBJECT_FIELDS, familiarity: num, source_note: str }));
  const out = await callModel({ role: 'model_1', prompt, schema });
  return mergeById(objects, out.objects, (o) => validObject(o) && o.familiarity >= 1 && o.familiarity <= 5);
}

/**
 * P1.4 [model_1 modify]~ : analogy_objects_2* -> analogy_objects_3*
 * Expresses target and object in one common base unit so they can be divided.
 * @param {any[]} objects
 */
export async function alignUnits(objects) {
  const prompt =
    'For each analogy object, choose one common base unit for its dimension (e.g. "m²", "kg", "m³", "s", "items") ' +
    'and convert both the target quantity and the object quantity into it. Return id, base_unit, target_base, object_base. ' +
    'Do the unit conversion carefully; do not divide the two quantities.\n\n' +
    JSON.stringify(objects.map(({ id, dimension, target_value, target_unit, object, object_value, object_unit }) =>
      ({ id, dimension, target_value, target_unit, object, object_value, object_unit })), null, 1);
  const schema = listSchema('objects', objSchema({ id: str, base_unit: str, target_base: num, object_base: num }));
  const out = await callModel({ role: 'model_1', prompt, schema });
  const byId = new Map((out.objects || []).map((o) => [o.id, o]));
  return objects
    .map((o) => {
      const u = byId.get(o.id);
      if (!u || !(u.target_base > 0) || !(u.object_base > 0)) return null;
      return { ...o, base_unit: u.base_unit, target_base: u.target_base, object_base: u.object_base };
    })
    .filter(Boolean);
}

/**
 * P1.7 [model_1 modify]~ : analogy_sentences_1* -> analogy_sentences_2*
 * Rewrites template sentences into fluent prose; any rewrite that changes the computed number is rejected.
 * @param {{id: string, sentence: string}[]} sentences
 * @param {any[]} calculated
 * @param {{ audience: string, analogyStyle: string }} settings
 */
export async function polishSentences(sentences, calculated, settings) {
  const prompt =
    `Rewrite each data analogy sentence so it reads naturally for ${settings.audience}. ` +
    'Keep it to one sentence, keep the number exactly as written, keep the compared object, and do not add new facts. Keep the same id.\n\n' +
    JSON.stringify(sentences, null, 1);
  const schema = listSchema('sentences', objSchema({ id: str, sentence: str }));
  const out = await callModel({ role: 'model_1', prompt, schema });
  const byId = new Map((out.sentences || []).map((s) => [s.id, s.sentence]));
  const calcById = new Map(calculated.map((c) => [c.id, c]));
  return sentences.map((s) => {
    const polished = byId.get(s.id);
    const calc = calcById.get(s.id);
    if (typeof polished === 'string' && polished.trim() && calc && preservesNumber(polished, calc)) {
      return { id: s.id, sentence: polished.trim(), rejected: false };
    }
    return { id: s.id, sentence: s.sentence, rejected: true };
  });
}

/**
 * P3.1 [model_1 generate]~ : chosen_analogy_2 -> theme_1 + design_keywords_1
 * @param {string} chosenAnalogy
 */
export async function generateTheme(chosenAnalogy) {
  const prompt =
    `Data analogy: "${chosenAnalogy}"\n\n` +
    'Propose a visual theme for a single-panel infographic illustration of this analogy (theme: 2–3 sentences describing the scene and mood), ' +
    'and design keywords in four groups: subjects (4–6 concrete things to draw, each drawable on its own), styles (3–5), colors (3–5 colour names or palettes), composition (2–4 layout ideas).';
  const list = { type: 'array', items: str };
  const schema = objSchema({ theme: str, keywords: objSchema({ subjects: list, styles: list, colors: list, composition: list }) });
  const out = await callModel({ role: 'model_1', prompt, schema });
  if (!out.theme || !out.keywords) throw new Error('The model returned no theme.');
  const clean = (/** @type {any} */ a) => [...new Set((a || []).map((x) => String(x).trim()).filter(Boolean))];
  return {
    theme: String(out.theme).trim(),
    keywords: {
      subjects: clean(out.keywords.subjects), styles: clean(out.keywords.styles),
      colors: clean(out.keywords.colors), composition: clean(out.keywords.composition),
    },
  };
}

/**
 * P3.5 [model_2 generate]~ : image_prompt -> illustration_material (one SVG per prompt)
 * @param {string} imagePrompt
 */
export async function generateIllustrationMaterial(imagePrompt) {
  const prompt =
    `${imagePrompt}\n\n` +
    'Draw it as one standalone SVG (viewBox="0 0 400 400", transparent background, no text, no external references, no scripts). ' +
    'Return the SVG markup in svg and a two-to-four word title.';
  const out = await callModel({ role: 'model_2', prompt, schema: objSchema({ title: str, svg: str }) });
  const svg = sanitizeSvg(String(out.svg || ''));
  if (!svg) throw new Error('The model returned no valid SVG.');
  return { title: String(out.title || 'element'), svg };
}

/** Validation for generated SVG: must be an <svg> element; strip active content. */
export function sanitizeSvg(svg) {
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < start) return '';
  let s = svg.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

/** Merge model-modified records back by id; keep the original when the modification is invalid. */
function mergeById(original, modified, isValid) {
  const byId = new Map((modified || []).map((o) => [o.id, o]));
  return original.map((o) => {
    const m = byId.get(o.id);
    return m && isValid(m) ? { ...o, ...m, id: o.id } : { ...o, familiarity: o.familiarity ?? 3, source_note: o.source_note ?? 'unverified' };
  });
}
