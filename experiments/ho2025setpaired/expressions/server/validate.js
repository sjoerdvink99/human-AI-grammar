// Validation of human inputs and generative outputs.

import { CONCEPT_IDS, DOMAINS, EXPRESSIONS } from './data/concepts.js';

export const DENSITIES = { all: 'every page', half: 'every other page', key: '2–3 key pages' };

/** settings_1: (instruction record) */
export function validateSettings(s, frameworks) {
  const errors = [];
  if (!frameworks.some((f) => f.id === s.frameworkId)) errors.push('frameworkId');
  const age = Number(s.childAge);
  if (!Number.isInteger(age) || age < 3 || age > 8) errors.push('childAge must be 3–8');
  if (!DOMAINS.includes(s.domain)) errors.push('domain');
  const max = Number(s.maxConcepts);
  if (!Number.isInteger(max) || max < 1 || max > 4) errors.push('maxConcepts must be 1–4');
  if (!(s.density in DENSITIES)) errors.push('density');
  if (errors.length) throw new Error('Invalid settings: ' + errors.join(', '));
  return { frameworkId: s.frameworkId, childAge: age, domain: s.domain, maxConcepts: max, density: s.density };
}

/** concepts_1: every id must come from the fixed CONCEPT_SET. */
export function validateConcepts(ids, max) {
  const uniq = [...new Set(ids)];
  const bad = uniq.filter((id) => !CONCEPT_IDS.includes(id));
  if (bad.length) throw new Error(`concepts outside the fixed set: ${bad.join(', ')}`);
  if (!uniq.length) throw new Error('no concepts selected');
  return max ? uniq.slice(0, max) : uniq;
}

const MAX_PART_CHARS = 280;
const cleanText = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/**
 * learning_contents: every content sits on a real page, uses a selected concept and only the
 * framework's component types, with short non-empty text. Assigns stable ids.
 */
export function validateLearningContents(raw, { book, concepts, framework, age }) {
  const pages = new Set(book.pages.map((p) => p.page));
  const types = framework.componentTypes.map((t) => t.type);
  const seen = new Set();
  const out = [];
  for (const lc of raw) {
    const page = Number(lc.page);
    if (!pages.has(page)) throw new Error(`learning content on unknown page ${lc.page}`);
    if (seen.has(page)) throw new Error(`two learning contents on page ${page}`);
    seen.add(page);
    if (!concepts.includes(lc.concept)) throw new Error(`learning content uses unselected concept ${lc.concept}`);
    const comps = (lc.components || []).map((c, i) => {
      if (!types.includes(c.type)) throw new Error(`component type ${c.type} not in framework ${framework.id}`);
      const text = cleanText(c.text);
      if (!text) throw new Error(`empty ${c.type} on page ${page}`);
      if (text.length > MAX_PART_CHARS) throw new Error(`${c.type} on page ${page} is too long`);
      return { id: `p${page}-c${i + 1}`, type: c.type, text, expected_answer: cleanText(c.expected_answer) };
    });
    if (!comps.length) throw new Error(`no components on page ${page}`);
    out.push({ id: `lc-p${page}`, page, concept: lc.concept, age, frameworkId: framework.id, components: comps });
  }
  if (!out.length) throw new Error('no learning contents generated');
  return out.sort((a, b) => a.page - b.page);
}

export function validatePartText(text) {
  const t = cleanText(text);
  if (!t) throw new Error('text cannot be empty');
  if (t.length > MAX_PART_CHARS) throw new Error(`text is longer than ${MAX_PART_CHARS} characters`);
  return t;
}

export function validateExpression(e) {
  return EXPRESSIONS.includes(e) ? e : 'neutral';
}
