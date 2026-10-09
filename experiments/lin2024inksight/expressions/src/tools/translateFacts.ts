import type { DataFact } from '../types';
import { fmt, pct } from './numbers';

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** one template per fact type */
export function translateFact(f: DataFact): string {
  const p = f.params;
  const n = (k: string) => Number(p[k]);
  switch (f.type) {
    case 'value':
      return `${f.subject} has a ${f.measure} of ${fmt(n('value'))}.`;
    case 'rank':
      return n('rank') === 1
        ? `${f.subject} has the highest ${f.measure} of all ${n('total')}.`
        : n('rank') === n('total')
          ? `${f.subject} has the lowest ${f.measure} of all ${n('total')}.`
          : `${f.subject} ranks ${ordinal(n('rank'))} of ${n('total')} in ${f.measure}.`;
    case 'difference':
      return `${f.subject} is ${fmt(Math.abs(n('diff')))} (${pct(Math.abs(n('pct')))}%) ${n('diff') >= 0 ? 'above' : 'below'} the average ${f.measure} of ${fmt(n('mean'))}.`;
    case 'extreme':
      return `Within ${f.subject}, the highest ${f.measure} is ${fmt(n('max'))} (${p.maxLabel}) and the lowest is ${fmt(n('min'))} (${p.minLabel}).`;
    case 'aggregate':
      return n('additive')
        ? `${cap(f.subject)} covers ${n('n')} values totalling ${fmt(n('sum'))}, an average of ${fmt(n('mean'))} each.`
        : `Across the ${n('n')} values in ${f.subject}, the average ${f.measure} is ${fmt(n('mean'))}.`;
    case 'range': {
      const c = n('change');
      return `From ${p.startLabel} to ${p.endLabel}, ${f.measure} ${c >= 0 ? 'rises' : 'falls'} from ${fmt(n('start'))} to ${fmt(n('end'))} (${c >= 0 ? '+' : '−'}${pct(Math.abs(n('pct')))}%).`;
    }
    case 'trend':
      return p.direction === 'stable'
        ? `${cap(f.measure)} stays roughly stable over ${f.subject}.`
        : `${cap(f.measure)} shows an ${p.direction} trend over ${f.subject}, about ${fmt(Math.abs(n('slope')))} per ${p.unit}.`;
    case 'correlation':
      return `In ${f.subject}, ${p.xName} and ${f.measure} are ${p.strength} ${p.sign} correlated (r = ${fmt(n('r'))}).`;
    case 'outlier':
      return `${p.label} stands out with a ${f.measure} of ${fmt(n('value'))}, far from the selection average of ${fmt(n('mean'))}.`;
    case 'proportion':
      return `${cap(f.subject)} accounts for ${pct(n('share'))}% of the total ${f.measure}.`;
  }
}

/** Process 1 — [tool_3 translate]: data_facts_1* → draft_texts_1* */
export function translateFacts(facts: DataFact[]): string[] {
  return facts.map(translateFact);
}
