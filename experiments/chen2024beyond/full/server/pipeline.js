// Model steps (model_1, model_2) and the orchestration of process 1 and process 3.
import { readFile } from 'node:fs/promises';
import { callModel, generateImage } from './llm.js';
import {
  composeAnalogyPrompt, validateObjects, executeCalculations, composeSentences, mergePolished,
  evaluateAnalogies, rankAnalogies, validateDesignKeywords, sanitizeSvg, formatNumber, DEFAULT_WEIGHTS,
} from '../public/lib/tools.js';

const FEW_SHOT_URL = new URL('../data/few_shot_examples.json', import.meta.url);

const OBJECT_ITEM = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    value: { type: 'number' },
    unit: { type: 'string' },
    description: { type: 'string' },
    familiarity: { type: 'integer', minimum: 1, maximum: 5 },
    concreteness: { type: 'integer', minimum: 1, maximum: 5 },
  },
  required: ['id', 'name', 'value', 'unit', 'description', 'familiarity', 'concreteness'],
};
const OBJECTS_SCHEMA = { type: 'object', properties: { objects: { type: 'array', items: OBJECT_ITEM } }, required: ['objects'] };

const SYSTEM_ANALOGY = 'You help journalists and designers make numbers relatable through familiar comparisons. You are careful with facts and units. Answer only with the requested JSON.';

/** P1.2 [model_1 generate]~ : analogy_prompt_1 → analogy_objects_1 */
export async function generateObjects(analogyPrompt) {
  const out = await callModel({
    system: SYSTEM_ANALOGY,
    prompt: `${analogyPrompt}\n\nGive each object a short id (o1, o2, ...).`,
    schema: OBJECTS_SCHEMA,
  });
  return validateObjects(out.objects);
}

/** P1.3 [model_1 modify]~ : analogy_objects_1 → analogy_objects_2 (measurements corrected and converted) */
export async function correctValues(objects, quantity) {
  const out = await callModel({
    system: SYSTEM_ANALOGY,
    prompt: [
      `The data quantity is ${formatNumber(quantity.value)} ${quantity.unit} (from: "${quantity.subject}").`,
      'Below are candidate comparison objects with measurements. Fact-check every measurement:',
      `- correct values that are wrong or implausible, using typical, widely cited figures;`,
      `- express every value as a number in exactly the unit "${quantity.unit}" (convert if needed) and set unit to "${quantity.unit}";`,
      '- keep each id; drop an object only if it has no meaningful measurement in this dimension.',
      '',
      JSON.stringify(objects, null, 1),
    ].join('\n'),
    schema: OBJECTS_SCHEMA,
  });
  return validateObjects(out.objects, objects);
}

/** P1.4 [model_1 modify]~ : analogy_objects_2 → analogy_objects_3 (descriptions corrected; values locked) */
export async function correctDescriptions(objects) {
  const out = await callModel({
    system: SYSTEM_ANALOGY,
    prompt: [
      'Improve the description of each comparison object:',
      '- one short sentence (max 20 words) that a general audience instantly pictures;',
      '- consistent with the given value and unit; fix factual errors in the text;',
      '- update the familiarity and concreteness ratings (1-5) if they are off.',
      'Keep id, name, value and unit unchanged.',
      '',
      JSON.stringify(objects, null, 1),
    ].join('\n'),
    schema: OBJECTS_SCHEMA,
  });
  const byId = new Map(validateObjects(out.objects, objects).map((o) => [o.id, o]));
  // Values were fixed in the previous step: carry them forward unchanged, take only descriptions and ratings.
  return objects.map((o) => {
    const m = byId.get(o.id);
    return m ? { ...o, description: m.description || o.description, familiarity: m.familiarity, concreteness: m.concreteness } : o;
  });
}

/** P1.7 [model_1 modify]~ : analogy_sentences_1 → analogy_sentences_2 */
export async function polishSentences(sentences, calculated, quantity) {
  const items = sentences.map((s) => {
    const c = calculated.find((x) => x.id === s.id);
    return { id: s.id, template: s.text, object: c.object.name, object_measure: `${c.object.value} ${c.object.unit}`, object_description: c.object.description, number_to_keep: c.key_number };
  });
  const out = await callModel({
    system: SYSTEM_ANALOGY,
    prompt: [
      `Context sentence: "${quantity.subject}"`,
      'Rewrite each template analogy into one fluent, vivid sentence for a general audience.',
      '- Refer to what the number measures (from the context sentence), not only the bare unit.',
      '- Keep the number in "number_to_keep" exactly as written (same digits); fix plural forms and grammar.',
      '- Do not add new numbers or facts. Max 30 words. Keep each id.',
      '',
      JSON.stringify(items, null, 1),
    ].join('\n'),
    schema: {
      type: 'object',
      properties: { sentences: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'] } } },
      required: ['sentences'],
    },
  });
  return mergePolished(sentences, out.sentences, calculated);
}

/** Process 1 — runs every step in order and reports each representation through emit(step, data). */
export async function runProcess1({ data_sentence, analogy_settings }, emit) {
  const fewShots = JSON.parse(await readFile(FEW_SHOT_URL, 'utf8'));
  const few_shot_examples = fewShots[analogy_settings?.strategy] || [];

  const { prompt: analogy_prompt, quantity } = composeAnalogyPrompt(data_sentence, analogy_settings, few_shot_examples);
  emit('analogy_prompt_1', { analogy_prompt, quantity, few_shot_examples });

  emit('running', 'analogy_objects_1');
  const analogy_objects_1 = await generateObjects(analogy_prompt);
  emit('analogy_objects_1', analogy_objects_1);

  emit('running', 'analogy_objects_2');
  const analogy_objects_2 = await correctValues(analogy_objects_1, quantity);
  emit('analogy_objects_2', analogy_objects_2);

  emit('running', 'analogy_objects_3');
  const analogy_objects_3 = await correctDescriptions(analogy_objects_2);
  emit('analogy_objects_3', analogy_objects_3);

  const calculated_analogies_1 = executeCalculations(analogy_objects_3, quantity, analogy_settings.strategy);
  emit('calculated_analogies_1', calculated_analogies_1);

  const analogy_sentences_1 = composeSentences(calculated_analogies_1, quantity);
  emit('analogy_sentences_1', analogy_sentences_1);

  emit('running', 'analogy_sentences_2');
  const analogy_sentences_2 = await polishSentences(analogy_sentences_1, calculated_analogies_1, quantity);
  emit('analogy_sentences_2', analogy_sentences_2);

  const ranking_scores_1 = evaluateAnalogies(calculated_analogies_1, analogy_settings.strategy, DEFAULT_WEIGHTS);
  emit('ranking_scores_1', ranking_scores_1);

  const ranked_analogies_1 = rankAnalogies(analogy_sentences_2, ranking_scores_1, calculated_analogies_1);
  emit('ranked_analogies_1', ranked_analogies_1);
  return ranked_analogies_1;
}

/** P3.1 [model_1 generate]~ : chosen_analogy_2 → theme_1 + design_keywords_1 */
export async function recommendDesign(chosenAnalogy) {
  if (!chosenAnalogy || !chosenAnalogy.trim()) throw new Error('The chosen analogy is empty.');
  const list = { type: 'array', items: { type: 'string' } };
  const out = await callModel({
    system: 'You are an illustration art director who turns data analogies into simple, clear infographic illustrations. Answer only with the requested JSON.',
    prompt: [
      `Data analogy: "${chosenAnalogy.trim()}"`,
      'Interpret the theme of this analogy in one sentence (what the illustration should make the viewer feel and understand).',
      'Then recommend illustration keywords:',
      '- visual_attributes: 4-6 style keywords (art style, colour palette, mood, perspective);',
      '- objects: 3-6 concrete things to draw (each a short noun phrase that can be drawn on its own);',
      '- backgrounds: 2-4 background scenes or settings.',
    ].join('\n'),
    schema: { type: 'object', properties: { theme: { type: 'string' }, visual_attributes: list, objects: list, backgrounds: list }, required: ['theme', 'visual_attributes', 'objects', 'backgrounds'] },
  });
  return validateDesignKeywords(out);
}

/** P3.5 [model_2 generate]~ : one image_prompt → one illustration material */
export async function generateMaterial(imagePrompt) {
  if (!imagePrompt?.prompt) throw new Error('Missing image prompt.');
  const raw = await generateImage({ prompt: imagePrompt.prompt, kind: imagePrompt.kind });
  return { id: imagePrompt.id, kind: imagePrompt.kind, keyword: imagePrompt.keyword, prompt: imagePrompt.prompt, svg: sanitizeSvg(raw) };
}
