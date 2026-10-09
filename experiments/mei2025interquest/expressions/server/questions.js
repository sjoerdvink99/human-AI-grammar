// @ts-check
// Shared pieces of processes 3 and 4 (both work with search_task, user_knowledge, question_candidates).
import { callModel } from './model.js';
import { KnowledgeUpdate, Question } from './schemas.js';
import { TOPICS } from './schemas.js';
import { applyKnowledgeUpdate } from './tools/memory.js';

export const brief = (/** @type {any[]} */ ks) => ks.map((k) => `- ${k.id} [${k.topic}, conf ${k.confidence}]: ${k.statement}`).join('\n') || '(none)';

/** Validate a generated question: choice formats need options; yes/no gets fixed options. */
export function normalizeQuestion(/** @type {import('zod').infer<typeof Question>} */ q) {
  if (q.format === 'yes_no') return { ...q, options: ['Yes', 'No'] };
  if (q.format === 'open') return { ...q, options: [] };
  if (q.options.length < 2) return { ...q, format: /** @type {const} */ ('open'), options: [] };
  return q;
}

/** Ask model_1 to generate a question from a prompt. */
export async function generateQuestion(/** @type {string} */ prompt, /** @type {any} */ input) {
  const q = await callModel({ role: 'model_1', op: 'generate', prompt, schema: Question, input });
  return normalizeQuestion(q);
}

/** Render the answer record as text for prompts. */
export const answerText = (/** @type {{selected: string[], text: string}} */ a) =>
  [a.selected.length ? `Selected: ${a.selected.join(', ')}` : '', a.text ? `Wrote: ${a.text}` : ''].filter(Boolean).join(' | ') || '(no answer)';

/**
 * Model call that turns question + answer into a knowledge update, applied deterministically.
 * @param {'modify'|'expand'} op
 */
export async function updateKnowledge(op, /** @type {any[]} */ knowledge, /** @type {any} */ question, /** @type {any} */ answer, /** @type {'clarification'|'exploration'} */ source) {
  const instruction = op === 'modify'
    ? `Revise the existing knowledge so it reflects the answer: change statements or confidences that the answer confirms, contradicts or sharpens (put them in "updated" with their id), remove items the answer refutes, and add an item only if nothing existing covers it.`
    : `Expand the knowledge with what the answer reveals: put 1–4 NEW items in "added". Only adjust existing items (in "updated") if the answer directly contradicts them. Do not remove anything unless contradicted.`;
  const prompt = `USER KNOWLEDGE:
${brief(knowledge)}

QUESTION ASKED: ${question.text}
${question.options?.length ? `OPTIONS: ${question.options.join(' / ')}` : ''}
USER ANSWER: ${answerText(answer)}

${instruction}
Topics must be one of: ${TOPICS.join(', ')}. Confidence is 0–1 (direct statements from the user ≈ 0.9).`;
  const update = await callModel({ role: 'model_1', op, prompt, schema: KnowledgeUpdate, input: { knowledge, question, answer } });
  return applyKnowledgeUpdate(knowledge, update, source);
}
