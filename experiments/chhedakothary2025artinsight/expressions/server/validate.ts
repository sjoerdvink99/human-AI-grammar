import type { GenerateOutput, ModifyOutput } from '../shared/types.js';

/** Pull the first JSON object out of model text (tolerates ```json fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(candidate.slice(start, end + 1));
}

function str(o: Record<string, unknown>, key: string, min: number, max: number): string {
  const v = o[key];
  if (typeof v !== 'string') throw new Error(`"${key}" must be a string`);
  const t = v.trim();
  if (t.length < min) throw new Error(`"${key}" is too short`);
  if (t.length > max) throw new Error(`"${key}" is too long`);
  return t;
}

function questions(o: Record<string, unknown>): string[] {
  const v = o.questions;
  if (!Array.isArray(v)) throw new Error('"questions" must be an array');
  const qs = v
    .filter((q): q is string => typeof q === 'string')
    .map((q) => q.trim())
    .filter(Boolean)
    .map((q) => (q.endsWith('?') ? q : `${q}?`));
  const unique = [...new Set(qs)];
  if (unique.length < 3) throw new Error('need at least 3 questions');
  return unique.slice(0, 6);
}

function obj(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('output must be a JSON object');
  return x as Record<string, unknown>;
}

export function validateGenerate(x: unknown): GenerateOutput {
  const o = obj(x);
  return {
    title: str(o, 'title', 1, 120).replace(/^["“]|["”]$/g, ''),
    descriptive_description: str(o, 'descriptive_description', 40, 3000),
    creative_description: str(o, 'creative_description', 40, 3000),
    questions: questions(o),
  };
}

export function validateModify(x: unknown): ModifyOutput {
  const o = obj(x);
  return {
    descriptive_description: str(o, 'descriptive_description', 40, 3000),
    creative_description: str(o, 'creative_description', 40, 3000),
    questions: questions(o),
  };
}
