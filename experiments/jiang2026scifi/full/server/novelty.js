// Novelty Generator: model_1 steps of process 2 (combination) and process 3 (transformation).
// One prompt per operation, built only from the representations in the preceding state.
import { callModel } from './llm.js';

export const ELEMENT_CATEGORIES = [
  'Technology', 'Society', 'Environment', 'Species', 'Politics', 'Economy', 'Culture', 'Physics',
];

const SYSTEM_BASE = 'You are model_1, a science-fiction worldbuilding assistant inside an ideation tool for writers. ' +
  'Be concrete, specific, and imaginative; avoid cliches and generic phrasing. Reply only with the requested JSON.';

const tropeBlock = (label, t) => `${label}: "${t.name}" (${t.category})\n${t.description}`;

export function normalizeSettings(s = {}) {
  const categories = Array.isArray(s.categories)
    ? s.categories.filter((c) => ELEMENT_CATEGORIES.includes(c))
    : [];
  const requirements = typeof s.requirements === 'string' ? s.requirements.trim().slice(0, 1000) : '';
  return { categories, requirements };
}

const settingsText = (s) => [
  s.categories.length ? `Target element categories: ${s.categories.join(', ')}` : 'Target element categories: any',
  s.requirements ? `Writer requirements: ${s.requirements}` : 'Writer requirements: none',
].join('\n');

const str = (x) => typeof x === 'string' && x.trim().length > 0;

/** Enforce the settings where the representation is produced: categories must be among the requested ones. */
export function validateInspirations(items, settings, extraField) {
  if (!Array.isArray(items)) throw new Error('inspirations must be an array');
  const allowed = settings.categories.length ? settings.categories : ELEMENT_CATEGORIES;
  const out = items
    .filter((it) => it && str(it.title) && str(it.description))
    .map((it) => ({
      title: it.title.trim(),
      category: allowed.includes(it.category) ? it.category : null,
      description: it.description.trim(),
      [extraField]: str(it[extraField]) ? it[extraField].trim() : '',
    }))
    .filter((it) => it.category !== null);
  if (out.length === 0) throw new Error('model returned no valid inspirations for the requested categories');
  return out;
}

async function withRetry(fn, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last;
}

const categoryEnum = (settings) => ({
  type: 'string',
  enum: settings.categories.length ? settings.categories : ELEMENT_CATEGORIES,
});

// ---------- Process 2: combination ----------

/** [model_1 extract] seed_trope_1 + additive_trope_1 + combination_settings_1 → trope_attributes_1 */
export async function extractTropeAttributes(seedTrope, additiveTrope, rawSettings) {
  const settings = normalizeSettings(rawSettings);
  const schema = {
    type: 'object',
    properties: {
      seed: { type: 'object', properties: { attributes: { type: 'array', items: { type: 'string' } } }, required: ['attributes'] },
      additive: { type: 'object', properties: { attributes: { type: 'array', items: { type: 'string' } } }, required: ['attributes'] },
    },
    required: ['seed', 'additive'],
  };
  return withRetry(async () => {
    const r = await callModel({
      role: 'model_1',
      system: SYSTEM_BASE,
      schema,
      prompt: [
        'Extract the key attributes of each of the two tropes below: the defining mechanisms, settings, social',
        'consequences, and emotional tensions that make each trope what it is. Give 4-6 short attributes per trope,',
        'favoring ones relevant to the target element categories.',
        '',
        tropeBlock('Seed trope', seedTrope),
        '',
        tropeBlock('Additive trope', additiveTrope),
        '',
        settingsText(settings),
      ].join('\n'),
    });
    const clean = (a) => (Array.isArray(a) ? a.filter(str).map((x) => x.trim()).slice(0, 8) : []);
    const out = {
      seed: { name: seedTrope.name, attributes: clean(r?.seed?.attributes) },
      additive: { name: additiveTrope.name, attributes: clean(r?.additive?.attributes) },
    };
    if (!out.seed.attributes.length || !out.additive.attributes.length) throw new Error('empty attributes');
    return out;
  });
}

/** [model_1 generate]~ trope_attributes_1 + combination_settings_1 → combination_inspirations_1* */
export async function generateCombinationInspirations(tropeAttributes, rawSettings, count = 4) {
  const settings = normalizeSettings(rawSettings);
  const schema = {
    type: 'object',
    properties: {
      inspirations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: categoryEnum(settings),
            description: { type: 'string' },
            combines: { type: 'string', description: 'which attribute of each trope is merged' },
          },
          required: ['title', 'category', 'description', 'combines'],
        },
      },
    },
    required: ['inspirations'],
  };
  return withRetry(async () => {
    const r = await callModel({
      role: 'model_1',
      system: SYSTEM_BASE,
      schema,
      prompt: [
        `Combine attributes of the two tropes into ${count} new, distinct science-fiction worldbuilding inspirations.`,
        'Each inspiration must merge at least one attribute from EACH trope into a single coherent world element,',
        'not just place them side by side. Each description is 2-4 sentences.',
        '',
        `Seed trope "${tropeAttributes.seed.name}" attributes:`,
        ...tropeAttributes.seed.attributes.map((a) => `- ${a}`),
        `Additive trope "${tropeAttributes.additive.name}" attributes:`,
        ...tropeAttributes.additive.attributes.map((a) => `- ${a}`),
        '',
        settingsText(settings),
      ].join('\n'),
    });
    return validateInspirations(r?.inspirations, settings, 'combines');
  });
}

// ---------- Process 3: transformation ----------

const stringList = { type: 'array', items: { type: 'string' } };

/** [model_1 extract] seed_trope_2 + transformation_settings_1 → implicit_constraints_1* */
export async function extractImplicitConstraints(seedTrope, rawSettings) {
  const settings = normalizeSettings(rawSettings);
  return withRetry(async () => {
    const r = await callModel({
      role: 'model_1',
      system: SYSTEM_BASE,
      schema: { type: 'object', properties: { constraints: stringList }, required: ['constraints'] },
      prompt: [
        'Identify 4-6 implicit constraints of the trope below: unstated assumptions that stories using it',
        'almost always take for granted (about physics, society, who holds power, scale, time, what is possible).',
        'Each constraint is one sentence starting with "It is assumed that".',
        '',
        tropeBlock('Seed trope', seedTrope),
        '',
        settingsText(settings),
      ].join('\n'),
    });
    const list = (r?.constraints || []).filter(str).map((s) => s.trim());
    if (!list.length) throw new Error('no implicit constraints returned');
    return list.slice(0, 8);
  });
}

/** [model_1 expand]~ implicit_constraints_1* + transformation_settings_1 → constraint_changes_1* */
export async function expandConstraintChanges(constraints, rawSettings) {
  const settings = normalizeSettings(rawSettings);
  return withRetry(async () => {
    const r = await callModel({
      role: 'model_1',
      system: SYSTEM_BASE,
      schema: { type: 'object', properties: { changes: stringList }, required: ['changes'] },
      prompt: [
        'For the implicit constraints below, propose ways to BREAK (invert, remove) or EXTEND (push to an extreme,',
        'apply to a new domain) them. Give one change per constraint, each one sentence starting with',
        '"Break:" or "Extend:".',
        '',
        'Implicit constraints:',
        ...constraints.map((c, i) => `${i + 1}. ${c}`),
        '',
        settingsText(settings),
      ].join('\n'),
    });
    const list = (r?.changes || []).filter(str).map((s) => s.trim());
    if (!list.length) throw new Error('no constraint changes returned');
    return list.slice(0, 10);
  });
}

/** [model_1 generate]~ constraint_changes_1* + transformation_settings_1 → transformation_inspirations_1* */
export async function generateTransformationInspirations(changes, rawSettings, count = 4) {
  const settings = normalizeSettings(rawSettings);
  const schema = {
    type: 'object',
    properties: {
      inspirations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: categoryEnum(settings),
            description: { type: 'string' },
            change: { type: 'string', description: 'the constraint change this inspiration builds on' },
          },
          required: ['title', 'category', 'description', 'change'],
        },
      },
    },
    required: ['inspirations'],
  };
  return withRetry(async () => {
    const r = await callModel({
      role: 'model_1',
      system: SYSTEM_BASE,
      schema,
      prompt: [
        `Generate ${count} surprising but internally coherent science-fiction worldbuilding inspirations,`,
        'each built on one of the constraint changes below. Work out the consequences so the world still makes',
        'sense after the change. Each description is 2-4 sentences.',
        '',
        'Constraint changes:',
        ...changes.map((c, i) => `${i + 1}. ${c}`),
        '',
        settingsText(settings),
      ].join('\n'),
    });
    return validateInspirations(r?.inspirations, settings, 'change');
  });
}
