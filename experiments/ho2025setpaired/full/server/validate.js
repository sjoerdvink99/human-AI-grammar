// Validation for generated representations; enforces the representation descriptions in code.
import { EXPRESSIONS } from './data.js';

const words = (s) => s.trim().split(/\s+/).filter(Boolean).length;
const SPEAKABLE = /^[\p{L}\p{N}\s.,!?'"’‘“”;:()\-–—]+$/u;

function text(v, name, maxWords) {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} must be a non-empty string`);
  const t = v.trim();
  if (words(t) > maxWords) throw new Error(`${name} is too long (${words(t)} words, max ${maxWords})`);
  if (!SPEAKABLE.test(t)) throw new Error(`${name} contains characters that cannot be spoken aloud`);
  return t;
}

/** concepts_1*: exactly one concept per page, each taken from the framework. */
export function validateConcepts(obj, pageCount, framework) {
  const list = obj?.concepts;
  if (!Array.isArray(list)) throw new Error('expected {"concepts": [...]}');
  const allowed = new Set(framework.concepts.map((c) => c.id));
  const out = [];
  for (let page = 0; page < pageCount; page++) {
    const item = list.find((c) => Number(c.page) === page);
    if (!item) throw new Error(`missing concept for page ${page}`);
    if (!allowed.has(item.conceptId)) throw new Error(`conceptId ${item.conceptId} for page ${page} is not in the framework`);
    out.push({ page, conceptId: item.conceptId, reason: typeof item.reason === 'string' ? item.reason : '' });
  }
  return out;
}

/** The quiz part: question, exactly 3 choices, and a valid answerIndex. */
export function validateQuiz(o) {
  const question = text(o.question, 'question', 30);
  if (!Array.isArray(o.choices) || o.choices.length !== 3) throw new Error('choices must be exactly 3 items');
  const choices = o.choices.map((c, i) => text(c, `choice ${i + 1}`, 10));
  if (new Set(choices.map((c) => c.toLowerCase())).size !== 3) throw new Error('choices must be distinct');
  const answerIndex = Number(o.answerIndex);
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 2) throw new Error('answerIndex must be 0, 1 or 2');
  return { question, choices, answerIndex };
}

/** learning_contents item for a page. */
export function validateLearningContent(o, page, conceptId) {
  if (!o || typeof o !== 'object') throw new Error(`page ${page}: content must be an object`);
  return {
    page,
    conceptId,
    ...validateQuiz(o),
    explanation: text(o.explanation, 'explanation', 60),
    motivation: text(o.motivation, 'motivation', 25),
  };
}

export function validateLearningContents(obj, concepts) {
  const list = obj?.pages;
  if (!Array.isArray(list)) throw new Error('expected {"pages": [...]}');
  return concepts.map(({ page, conceptId }) => {
    const item = list.find((p) => Number(p.page) === page);
    if (!item) throw new Error(`missing content for page ${page}`);
    return validateLearningContent(item, page, conceptId);
  });
}

/** Only the requested components are replaced; everything else is carried forward unchanged. */
export function validateRegeneration(obj, components, current) {
  const next = { ...current };
  if (components.includes('quiz')) Object.assign(next, validateQuiz(obj));
  if (components.includes('explanation')) next.explanation = text(obj.explanation, 'explanation', 60);
  if (components.includes('motivation')) next.motivation = text(obj.motivation, 'motivation', 25);
  return next;
}

/** robot_expression_1: one value of the predefined set. */
export function validateExpression(obj) {
  const e = String(obj?.expression ?? '').toLowerCase().trim();
  if (!EXPRESSIONS.includes(e)) throw new Error(`expression must be one of ${EXPRESSIONS.join(', ')}`);
  return e;
}
