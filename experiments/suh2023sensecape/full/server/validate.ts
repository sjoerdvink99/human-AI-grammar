/** Validation of generative outputs (the `~` steps), enforced where they are produced. */

export class ValidationError extends Error {}

const clean = (s: unknown) =>
  typeof s === 'string' ? s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\s+/g, ' ').trim() : '';

function stringArray(obj: unknown, key: string): string[] {
  const v = (obj as Record<string, unknown> | null)?.[key];
  if (!Array.isArray(v)) throw new ValidationError(`Missing "${key}" array`);
  return v.map(clean).filter(Boolean);
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** questions_1*: exactly 25 distinct questions. */
export function validateQuestions(obj: unknown): string[] {
  const qs = dedupe(stringArray(obj, 'questions')).map((q) => (q.endsWith('?') ? q : `${q}?`));
  if (qs.length < 25) throw new ValidationError(`Expected 25 questions, got ${qs.length}`);
  return qs.slice(0, 25);
}

/** subtopics_1*, dive_subtopics_1*: short terms (1–6 words), 3–8 items. */
export function validateSubtopics(obj: unknown): string[] {
  const items = dedupe(stringArray(obj, 'subtopics'))
    .map((s) => s.replace(/[.:;]+$/, ''))
    .filter((s) => s.split(' ').length <= 6 && s.length <= 60);
  if (items.length < 3) throw new ValidationError('Too few valid subtopic terms');
  return items.slice(0, 8);
}

/** line_summaries_1*: one summary per paragraph. */
export function validateLineSummaries(obj: unknown, paragraphCount: number): string[] {
  const items = stringArray(obj, 'line_summaries');
  if (items.length !== paragraphCount)
    throw new ValidationError(`Expected ${paragraphCount} line summaries, got ${items.length}`);
  return items;
}

/** summary_1 */
export function validateSummary(obj: unknown): string {
  const s = clean((obj as Record<string, unknown> | null)?.summary);
  if (!s) throw new ValidationError('Empty summary');
  return s;
}

/** keywords_1*: 3–8 keywords. */
export function validateKeywords(obj: unknown): string[] {
  const k = dedupe(stringArray(obj, 'keywords')).filter((s) => s.split(' ').length <= 4);
  if (k.length < 1) throw new ValidationError('No keywords');
  return k.slice(0, 8);
}

/** canvas_topic_1, generated_topic_1: a short title. */
export function validateTopic(obj: unknown): string {
  const t = clean((obj as Record<string, unknown> | null)?.topic).replace(/^["']|["'.]$/g, '');
  if (!t) throw new ValidationError('Empty topic');
  return t.split(' ').slice(0, 8).join(' ');
}

/** Free-text model_1 outputs. */
export function validateText(s: string): string {
  // Responses are shown as plain prose; strip residual Markdown emphasis and heading marks.
  const t = s
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
  if (!t) throw new ValidationError('Empty response');
  return t;
}

/** Runs a generator up to `attempts` times until validation passes. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!(e instanceof ValidationError)) throw e;
    }
  }
  throw last;
}
