/** Prompts and output validation for the second model role (model_2). */

export const SCORE_SYSTEM =
  'You are a strict, consistent evaluator of AI responses. You grade one response at a time against the criteria you are given and return only the requested JSON.';

export function buildScorePrompt(a: { criteria: string; min: number; max: number; prompt: string; response: string }) {
  return [
    `Grading criteria:\n${a.criteria}`,
    `Give a score from ${a.min} (worst) to ${a.max} (best) and a one-sentence explanation.`,
    a.prompt ? `<prompt>\n${a.prompt}\n</prompt>` : '',
    `<response>\n${a.response}\n</response>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const SCORE_SCHEMA = (min: number, max: number) => ({
  type: 'object',
  properties: {
    score: { type: 'number', minimum: min, maximum: max },
    explanation: { type: 'string' },
  },
  required: ['score', 'explanation'],
});

export function validateScore(j: any, min: number, max: number) {
  const score = Number(j?.score);
  if (!Number.isFinite(score)) return { score: null, error: 'Scorer did not return a number' };
  if (score < min || score > max) return { score: null, error: `Score ${score} outside ${min}–${max}` };
  return { score, explanation: String(j?.explanation ?? '') };
}

export const EXTRACT_SYSTEM =
  'You extract one numeric value from a text according to an instruction. If the text does not contain the requested value, return null. Return only the requested JSON.';

export function buildExtractPrompt(a: { instruction: string; response: string }) {
  return `Instruction: ${a.instruction}\n\n<text>\n${a.response}\n</text>`;
}

export const EXTRACT_SCHEMA = {
  type: 'object',
  properties: { value: { type: ['number', 'null'] } },
  required: ['value'],
};

export function validateExtract(j: any) {
  if (j?.value === null || j?.value === undefined) return { value: null };
  const value = Number(j.value);
  return Number.isFinite(value) ? { value } : { value: null, error: 'Extractor did not return a number' };
}
