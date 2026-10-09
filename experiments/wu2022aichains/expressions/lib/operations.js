// One function per model operation in design.json. Each prompt is built only from the
// representations in the state that precedes the operation.
import { callModel } from './model.js';
import { nodePrompt } from './reviewChain.js';

export const SHORTHAND_TYPES = ['abbreviation', 'acronym', 'keywords', 'initials', 'not_shorthand'];
export const PHRASE_TYPES = ['question', 'statement', 'request', 'greeting', 'exclamation', 'other'];

const SYSTEM = 'You are one step in a chain of language-model operations. ' +
  'Do exactly the single operation asked, and return only the requested JSON.';

// ---------- schema + validation helpers ----------
const stringList = (key, min = 1, max = 12) => ({
  type: 'object',
  properties: { [key]: { type: 'array', items: { type: 'string' }, minItems: min, maxItems: max } },
  required: [key],
});
const stringField = (key) => ({
  type: 'object',
  properties: { [key]: { type: 'string' } },
  required: [key],
});
const enumField = (key, values) => ({
  type: 'object',
  properties: { [key]: { type: 'string', enum: values } },
  required: [key],
});

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required`);
  return value.trim();
}
function requireList(value, name) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${name} must be a non-empty list`);
  return value;
}
export function cleanList(list, max = 12) {
  if (!Array.isArray(list)) throw new Error('Model returned an invalid list');
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  if (out.length === 0) throw new Error('Model returned an empty list');
  return out.slice(0, max);
}
function cleanText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Model returned empty text');
  return text.trim();
}
function numbered(list) {
  return list.map((x, i) => `${i + 1}. ${x}`).join('\n');
}
/** Align a model's per-item answers to the input list; throws if lengths differ. */
function aligned(out, n, what) {
  const list = Array.isArray(out) ? out.map((s) => (typeof s === 'string' ? s.trim() : '')) : [];
  if (list.length !== n || list.some((s) => !s)) {
    throw new Error(`Model returned ${list.length} ${what} for ${n} items; please regenerate`);
  }
  return list;
}

// ---------- Process 1–3: review chain ----------
export async function extractProblems({ review_chain, original_feedback }) {
  const feedback = requireText(original_feedback, 'original_feedback');
  const out = await callModel({
    system: SYSTEM,
    prompt: `${nodePrompt(review_chain, 'extract')}\n\nPeer feedback:\n"""\n${feedback}\n"""\n\nReturn {"problems": [...]}.`,
    schema: stringList('problems', 1, 10),
  });
  return { problems: cleanList(out.problems, 10) };
}

async function suggestionsFor(instruction, problems) {
  const out = await callModel({
    system: SYSTEM,
    prompt: `${instruction}\n\nProblems:\n${numbered(problems)}\n\n` +
      `Return {"suggestions": [...]} with exactly ${problems.length} items, item i answering problem i.`,
    schema: stringList('suggestions', problems.length, problems.length),
  });
  const texts = aligned(out.suggestions, problems.length, 'suggestions');
  return texts.map((text, problem) => ({ problem, text }));
}

export async function generateSuggestions({ review_chain, problems }) {
  requireList(problems, 'problems');
  return { suggestions: await suggestionsFor(nodePrompt(review_chain, 'generate'), problems) };
}

export async function generatePromptedSuggestions({ review_chain, problems, ideation_prompt }) {
  requireList(problems, 'problems');
  void review_chain; // carried forward in the state; the human's ideation prompt directs this step
  const instruction = requireText(ideation_prompt, 'ideation_prompt');
  return { prompted_suggestions: await suggestionsFor(instruction, problems) };
}

export async function composeReview({ review_chain, problems, suggestions }) {
  requireList(problems, 'problems');
  const items = requireList(suggestions, 'suggestions').filter((s) => s && String(s.text || '').trim());
  if (!items.length) throw new Error('suggestions must contain text');
  const lines = items
    .map((s) => `- Problem: ${problems[s.problem] ?? '(general)'}\n  Suggestion: ${s.text.trim()}`)
    .join('\n');
  const out = await callModel({
    system: SYSTEM,
    prompt: `${nodePrompt(review_chain, 'compose')}\n\nProblems and suggestions:\n${lines}\n\nReturn {"review": "..."}.`,
    schema: stringField('review'),
  });
  return { review: cleanText(out.review) };
}

// ---------- Process 5: flashcards ----------
export async function generateInteractionTypes({ city }) {
  const c = requireText(city, 'city');
  const out = await callModel({
    system: SYSTEM,
    prompt: `A traveller is visiting ${c}. List 6 short types of everyday interactions they are likely to have ` +
      `with locals there (e.g. "ordering coffee"). Return {"interaction_types": [...]}.`,
    schema: stringList('interaction_types', 3, 10),
  });
  return { interaction_types: cleanList(out.interaction_types, 10) };
}

export async function generateEnglishExamples({ interaction_types }) {
  const types = requireList(interaction_types, 'interaction_types');
  const out = await callModel({
    system: SYSTEM,
    prompt: `For each interaction type, write one short, natural English sentence a traveller would say.\n\n` +
      `Interaction types:\n${numbered(types)}\n\nReturn {"english_examples": [...]} with exactly ${types.length} items, in order.`,
    schema: stringList('english_examples', types.length, types.length),
  });
  const texts = aligned(out.english_examples, types.length, 'examples');
  return { english_examples: texts.map((text, i) => ({ type: types[i], text })) };
}

export async function translateToFrench({ english_examples }) {
  const ex = requireList(english_examples, 'english_examples');
  const out = await callModel({
    system: SYSTEM,
    prompt: `Translate each English sentence into natural, polite French.\n\n${numbered(ex.map((e) => e.text))}\n\n` +
      `Return {"french_examples": [...]} with exactly ${ex.length} items, in order.`,
    schema: stringList('french_examples', ex.length, ex.length),
  });
  return { french_examples: aligned(out.french_examples, ex.length, 'translations') };
}

// ---------- Process 6: metaphors ----------
export async function generateTraits({ concept }) {
  const c = requireText(concept, 'concept');
  const out = await callModel({
    system: SYSTEM,
    prompt: `List 5 distinctive traits or properties of the concept "${c}", each as a short phrase. Return {"traits": [...]}.`,
    schema: stringList('traits', 2, 8),
  });
  return { traits: cleanList(out.traits, 8) };
}

export async function generateMetaphors({ traits }) {
  const t = requireList(traits, 'traits');
  const out = await callModel({
    system: SYSTEM,
    prompt: `For each trait, write one vivid metaphor (a single sentence) that captures it. ` +
      `Do not name the original concept.\n\nTraits:\n${numbered(t)}\n\n` +
      `Return {"metaphors": [...]} with exactly ${t.length} items, in order.`,
    schema: stringList('metaphors', t.length, t.length),
  });
  const texts = aligned(out.metaphors, t.length, 'metaphors');
  return { metaphors: texts.map((text, i) => ({ trait: t[i], text })) };
}

// ---------- Process 7: visualization debugging ----------
export function parseSpec(spec) {
  const obj = typeof spec === 'string' ? JSON.parse(spec) : spec;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('vegalite_spec must be a JSON object');
  if (!obj.mark && !obj.layer && !obj.concat && !obj.hconcat && !obj.vconcat && !obj.facet && !obj.repeat) {
    throw new Error('vegalite_spec has no mark or composition');
  }
  return obj;
}

export async function describeVisualization({ vegalite_spec }) {
  const spec = parseSpec(vegalite_spec);
  const out = await callModel({
    system: SYSTEM,
    prompt: `Describe in plain English what this Vega-Lite specification draws: chart type, data fields, ` +
      `encodings (axes, color, size), scales, sorting, titles and any data values that matter.\n\n` +
      `${JSON.stringify(spec, null, 2)}\n\nReturn {"visualization_description": "..."}.`,
    schema: stringField('visualization_description'),
  });
  return { visualization_description: cleanText(out.visualization_description) };
}

export async function extractRelevantConstraints({ visualization_description, visualization_constraints }) {
  const desc = requireText(visualization_description, 'visualization_description');
  const constraints = cleanList(requireList(visualization_constraints, 'visualization_constraints'), 50);
  const out = await callModel({
    system: SYSTEM,
    prompt: `Here is a description of a chart:\n${desc}\n\nHere are visualization guidelines:\n${numbered(constraints)}\n\n` +
      `Select the guidelines that apply to this chart. Return {"relevant_constraints": [...]} copying each chosen guideline verbatim.`,
    schema: stringList('relevant_constraints', 0, constraints.length),
  });
  // Enforce: relevant_constraints ⊆ visualization_constraints.
  const byKey = new Map(constraints.map((c) => [c.toLowerCase(), c]));
  const chosen = [];
  for (const c of out.relevant_constraints || []) {
    const key = String(c).trim().replace(/^\d+\.\s*/, '').toLowerCase();
    if (byKey.has(key) && !chosen.includes(byKey.get(key))) chosen.push(byKey.get(key));
  }
  return { relevant_constraints: chosen };
}

export async function evaluateVisualization({ vegalite_spec, visualization_description, relevant_constraints }) {
  const spec = parseSpec(vegalite_spec);
  const desc = requireText(visualization_description, 'visualization_description');
  const rel = Array.isArray(relevant_constraints) ? relevant_constraints : [];
  const out = await callModel({
    system: SYSTEM,
    prompt: `Check this chart against the guidelines and report which are violated and why. ` +
      `If none are violated, say so.\n\nChart description:\n${desc}\n\nVega-Lite spec:\n${JSON.stringify(spec, null, 2)}\n\n` +
      `Guidelines:\n${rel.length ? numbered(rel) : '(none selected)'}\n\nReturn {"validation": "..."}.`,
    schema: stringField('validation'),
  });
  return { validation: cleanText(out.validation) };
}

export async function fixVisualization({ vegalite_spec, validation }) {
  const spec = parseSpec(vegalite_spec);
  const v = requireText(validation, 'validation');
  const out = await callModel({
    system: SYSTEM,
    prompt: `Revise this Vega-Lite spec so it fixes the problems in the validation. Keep the data and intent; ` +
      `change only what is needed.\n\nSpec:\n${JSON.stringify(spec, null, 2)}\n\nValidation:\n${v}\n\n` +
      `Return {"vegalite_spec": "<the full revised spec as a JSON string>"}.`,
    schema: stringField('vegalite_spec'),
  });
  let revised;
  try {
    revised = parseSpec(out.vegalite_spec);
  } catch (e) {
    throw new Error(`Model returned an invalid spec: ${e.message}`);
  }
  return { vegalite_spec: revised };
}

// ---------- Process 8–9: assisted text entry ----------
export async function classifyShorthand({ entered_text }) {
  const t = requireText(entered_text, 'entered_text');
  const out = await callModel({
    system: SYSTEM,
    prompt: `Classify what kind of shorthand this typed text is.\n` +
      `abbreviation = shortened words (e.g. "pls hlp w/ hw"); acronym = letters standing for a known phrase ("brb"); ` +
      `keywords = a few content words standing for a sentence ("coffee tomorrow 9?"); ` +
      `initials = first letter of each word of an unknown sentence ("iwtgh"); not_shorthand = ordinary text.\n\n` +
      `Text: "${t}"\n\nReturn {"shorthand_type": one of ${SHORTHAND_TYPES.join(', ')}}.`,
    schema: enumField('shorthand_type', SHORTHAND_TYPES),
  });
  if (!SHORTHAND_TYPES.includes(out.shorthand_type)) throw new Error('Model returned an invalid shorthand_type');
  return { shorthand_type: out.shorthand_type };
}

export async function expandShorthand({ entered_text, shorthand_type }) {
  const t = requireText(entered_text, 'entered_text');
  if (!SHORTHAND_TYPES.includes(shorthand_type)) throw new Error('shorthand_type is invalid');
  const out = await callModel({
    system: SYSTEM,
    prompt: `The user typed "${t}", which is shorthand of type "${shorthand_type}". ` +
      `Propose 5 different full sentences the user may mean. Return {"expansion_options": [...]}.`,
    schema: stringList('expansion_options', 1, 8),
  });
  return { expansion_options: cleanList(out.expansion_options, 8) };
}

export async function classifyPhrase({ entered_text }) {
  const t = requireText(entered_text, 'entered_text');
  const out = await callModel({
    system: SYSTEM,
    prompt: `The user has started typing a sentence: "${t}". Classify what kind of sentence it is becoming. ` +
      `Return {"phrase_type": one of ${PHRASE_TYPES.join(', ')}}.`,
    schema: enumField('phrase_type', PHRASE_TYPES),
  });
  if (!PHRASE_TYPES.includes(out.phrase_type)) throw new Error('Model returned an invalid phrase_type');
  return { phrase_type: out.phrase_type };
}

export async function generateCompletions({ entered_text, phrase_type }) {
  const t = requireText(entered_text, 'entered_text');
  if (!PHRASE_TYPES.includes(phrase_type)) throw new Error('phrase_type is invalid');
  const out = await callModel({
    system: SYSTEM,
    prompt: `The user has typed the beginning of a ${phrase_type}: "${t}". ` +
      `Propose 5 different completed sentences that each start with exactly that text. Return {"completions": [...]}.`,
    schema: stringList('completions', 1, 8),
  });
  // Enforce that completions continue the entered text.
  const prefix = t.toLowerCase();
  const list = cleanList(out.completions, 8)
    .filter((c) => c.toLowerCase().startsWith(prefix) && c.length > t.length);
  if (!list.length) throw new Error('Model returned no completions that continue the entered text; please regenerate');
  return { completions: list };
}
