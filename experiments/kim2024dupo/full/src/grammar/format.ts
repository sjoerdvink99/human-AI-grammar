import type { Rule } from '../types';

/** Formal text form of a rule, e.g. `modify legend { orient: "top" }`. */
export function formatRule(r: Rule): string {
  const opt =
    r.option && Object.keys(r.option).length
      ? ' { ' + Object.entries(r.option).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ') + ' }'
      : '';
  return `${r.action} ${r.specifier}${opt}`;
}

/** Stable identity of a rule, used for diffing and de-duplication. */
export const ruleKey = (r: Rule) => formatRule(r);
