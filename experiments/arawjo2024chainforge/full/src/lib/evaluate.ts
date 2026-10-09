// [tool evaluate]: deterministic rule-based scoring (evaluation_rule / ground_truth_rule).
import type { ResponseRecord, SimpleRule } from '../types';

export function applySimpleRule(rule: SimpleRule, text: string, r: Pick<ResponseRecord, 'vars' | 'meta'>): boolean {
  let target = rule.compareTo === 'variable' ? r.meta[rule.variable] ?? r.vars[rule.variable] ?? '' : rule.value;
  let t = text.trim();
  if (!rule.caseSensitive && rule.op !== 'matches regex') {
    t = t.toLowerCase();
    target = target.toLowerCase();
  }
  target = target.trim();
  let ok: boolean;
  switch (rule.op) {
    case 'contains': ok = t.includes(target); break;
    case 'equals': ok = t === target; break;
    case 'starts with': ok = t.startsWith(target); break;
    case 'ends with': ok = t.endsWith(target); break;
    case 'matches regex': {
      try { ok = new RegExp(target, rule.caseSensitive ? '' : 'i').test(t); } catch { ok = false; }
      break;
    }
    default: ok = false;
  }
  return rule.negate ? !ok : ok;
}
