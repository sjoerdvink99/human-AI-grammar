// Validation of inputs and generative outputs for each representation.

export class ValidationError extends Error {}

export function requireText(v, name, max = 4000) {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${name} must be non-empty text`);
  if (v.length > max) throw new ValidationError(`${name} is too long`);
  return v;
}

/** activity_context: list of {question, answer} turns. */
export function validateActivityContext(ctx) {
  if (!Array.isArray(ctx) || ctx.length === 0) throw new ValidationError('activity_context must be a non-empty list of turns');
  for (const t of ctx) {
    requireText(t?.question, 'activity_context.question');
    requireText(t?.answer, 'activity_context.answer');
  }
  return ctx;
}

/** followup_question output with coverage info used by the loop check. */
export function validateFollowup(obj) {
  if (!obj || typeof obj !== 'object') throw new ValidationError('followup reply is not an object');
  const uncovered = Array.isArray(obj.uncovered_topics) ? obj.uncovered_topics.map(String) : [];
  const covered = Array.isArray(obj.covered_topics) ? obj.covered_topics.map(String) : [];
  const allCovered = obj.all_covered === true && uncovered.length === 0;
  const question = typeof obj.question === 'string' && obj.question.trim() ? obj.question.trim() : null;
  if (!allCovered && !question) throw new ValidationError('followup reply has uncovered topics but no question');
  return { covered_topics: covered, uncovered_topics: uncovered, all_covered: allCovered, followup_question: allCovered ? null : question };
}

export function validateOption(o, name = 'option') {
  if (!o || typeof o !== 'object') throw new ValidationError(`${name} must be an object`);
  requireText(o.title, `${name}.title`, 200);
  requireText(o.description, `${name}.description`, 1500);
  return { title: o.title.trim(), description: o.description.trim() };
}

/** activity_options: exactly three distinct options. */
export function validateOptions(list) {
  if (!Array.isArray(list) || list.length !== 3) throw new ValidationError('activity_options must contain exactly three options');
  const opts = list.map((o, i) => validateOption(o, `activity_options[${i}]`));
  const titles = new Set(opts.map((o) => o.title.toLowerCase()));
  if (titles.size !== 3) throw new ValidationError('activity_options must be distinct');
  return opts;
}

export function validateProposal(p) {
  const base = validateOption(p, 'counterproposal');
  const rationale = typeof p.rationale === 'string' ? p.rationale.trim() : '';
  return { ...base, rationale };
}
