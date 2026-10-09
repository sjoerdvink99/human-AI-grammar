import type { EvalRule, EvalValue, GroundTruthRule, ResponseRecord } from '../types';
import { fillTemplate } from './templates';

/** tool evaluate (process 4/10): evaluation_rule → evaluation_scores (categorical pass/fail) */
export function applyRule(rule: EvalRule, r: ResponseRecord): boolean {
  const target = fillTemplate(rule.value, r.vars, r.metavars);
  if (rule.operator === 'regex') {
    try {
      return new RegExp(target, rule.caseSensitive ? '' : 'i').test(r.text);
    } catch {
      return false;
    }
  }
  const text = rule.caseSensitive ? r.text : r.text.toLowerCase();
  const t = rule.caseSensitive ? target : target.toLowerCase();
  switch (rule.operator) {
    case 'contains':
      return text.includes(t);
    case 'not_contains':
      return !text.includes(t);
    case 'starts_with':
      return text.trimStart().startsWith(t);
    case 'ends_with':
      return text.trimEnd().endsWith(t);
    case 'equals':
      return text.trim() === t.trim();
  }
}

export const normalizeAnswer = (s: string) =>
  s.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();

/** tool evaluate (process 6): ground_truth_rule → ground_truth_scores */
export function matchGroundTruth(rule: GroundTruthRule, r: ResponseRecord): boolean | null {
  const truth = r.metavars[rule.column] ?? r.vars[rule.column];
  if (truth === undefined) return null;
  const a = rule.normalize ? normalizeAnswer(r.text) : r.text.trim();
  const b = rule.normalize ? normalizeAnswer(truth) : truth.trim();
  if (rule.operator === 'equals') return a === b;
  if (rule.operator === 'starts_with') return a.startsWith(b);
  return a.includes(b);
}

/** tool compose: responses* + scores* → evaluated_responses* */
export function attachEval(
  responses: ResponseRecord[],
  nodeId: string,
  label: string,
  kind: 'categorical' | 'numeric',
  values: EvalValue[],
  notes?: (string | null | undefined)[],
): ResponseRecord[] {
  return responses.map((r, i) => ({
    ...r,
    evals: { ...r.evals, [nodeId]: { value: values[i] ?? null, kind, label, note: notes?.[i] ?? undefined } },
  }));
}
