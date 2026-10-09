/** Validation of generative outputs (the `~` steps). Pure functions, unit-tested. */
import type { SemanticMapping, ComparisonSummary } from '../src/types.ts';

/** Strip markdown fences / surrounding prose from a model reply containing code. */
export function cleanCode(text: string): string {
  const fenced = /```(?:javascript|js|p5)?\s*\n([\s\S]*?)```/i.exec(text);
  return (fenced ? fenced[1] : text).trim() + '\n';
}

/** Returns an error message, or null if the code looks like a runnable p5 sketch. */
export function validateSketchCode(code: string): string | null {
  try {
    // Compiles without running the code.
    new Function(code);
  } catch (e) {
    return `Syntax error: ${(e as Error).message}`;
  }
  if (!/function\s+setup\s*\(/.test(code) && !/\bsetup\s*=\s*(?:function|\()/.test(code)) {
    return 'The sketch has no setup() function.';
  }
  return null;
}

/** Parse the first JSON value (object or array) in a model reply. */
export function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    if (start < 0) throw new Error('No JSON in model output');
    const open = t[start];
    const close = open === '{' ? '}' : ']';
    const end = t.lastIndexOf(close);
    return JSON.parse(t.slice(start, end + 1));
  }
}

/** Continuations only: drops a repeated copy of the prompt the model may have prefixed. */
export function parseSuggestions(text: string, prompt = ''): string[] {
  const v = extractJson(text);
  const arr = Array.isArray(v) ? v : (v as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(arr)) throw new Error('Suggestions are not a list');
  return arr
    .filter((s): s is string => typeof s === 'string')
    .map((s) => {
      const p = prompt.trim().toLowerCase();
      return p && s.trim().toLowerCase().startsWith(p) ? s.trim().slice(p.length) : s;
    })
    .filter((s) => s.trim().length > 0)
    .slice(0, 3);
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

export function parseSemanticMap(text: string): SemanticMapping[] {
  const v = extractJson(text) as { mappings?: unknown };
  const arr = Array.isArray(v) ? v : v.mappings;
  if (!Array.isArray(arr)) throw new Error('Semantic map has no mappings');
  const out: SemanticMapping[] = [];
  const used = new Set<string>();
  for (const m of arr as Record<string, unknown>[]) {
    const phrase = String(m.phrase ?? '').trim();
    const variable = String(m.variable ?? '').trim();
    let min = Number(m.min);
    let max = Number(m.max);
    let value = Number(m.value);
    if (!phrase || !IDENT.test(variable) || used.has(variable)) continue;
    if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
    if (min > max) [min, max] = [max, min];
    if (min === max) max = min + 1;
    if (!Number.isFinite(value)) value = (min + max) / 2;
    value = Math.min(max, Math.max(min, value));
    used.add(variable);
    out.push({ phrase, variable, min, max, value, description: String(m.description ?? '') });
  }
  if (out.length === 0) throw new Error('Semantic map is empty');
  return out.slice(0, 6);
}

export function parseComparison(text: string): ComparisonSummary {
  const v = extractJson(text) as Record<string, unknown>;
  const pick = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
  const s = { semantic: pick('semantic'), visual: pick('visual'), code: pick('code') };
  if (!s.semantic && !s.visual && !s.code) throw new Error('Comparison is empty');
  return s;
}
