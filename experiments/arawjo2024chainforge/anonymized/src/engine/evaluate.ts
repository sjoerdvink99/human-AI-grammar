/**
 * [tool evaluate] (P4, P6, P10): r17/r34 spec × records → r22/r35/r54 pass|fail
 * [tool compose] attach evaluation values to records → r23/r27/r36/r42/r47/r55
 */
import type { EvalValue, EvaluatedRecord, ResponseRecord, SimpleEvalSpec, Verdict } from '../types';
import { fillTemplate } from './template';

export function simpleEvaluate(spec: SimpleEvalSpec, r: ResponseRecord): { value: Verdict | null; error?: string } {
  const target = fillTemplate(spec.value, r.vars, r.metavars);
  const resp = spec.caseSensitive ? r.response : r.response.toLowerCase();
  const val = spec.caseSensitive ? target : target.toLowerCase();
  let ok: boolean;
  switch (spec.operator) {
    case 'contains':
      ok = resp.includes(val);
      break;
    case 'equals':
      ok = resp.trim() === val.trim();
      break;
    case 'starts_with':
      ok = resp.trimStart().startsWith(val);
      break;
    case 'ends_with':
      ok = resp.trimEnd().endsWith(val);
      break;
    case 'regex':
      try {
        ok = new RegExp(target, spec.caseSensitive ? '' : 'i').test(r.response);
      } catch (e: any) {
        return { value: null, error: `Bad regex: ${e.message}` };
      }
      break;
  }
  if (spec.negate) ok = !ok;
  return { value: ok ? 'pass' : 'fail' };
}

export function attachEval(
  records: ResponseRecord[],
  values: { value: EvalValue; explanation?: string; error?: string }[],
  kind: 'categorical' | 'numeric',
  evaluator: string,
): EvaluatedRecord[] {
  return records.map((r, i) => ({
    ...r,
    eval: { value: values[i]?.value ?? null, kind, explanation: values[i]?.explanation, error: values[i]?.error, evaluator },
  }));
}
