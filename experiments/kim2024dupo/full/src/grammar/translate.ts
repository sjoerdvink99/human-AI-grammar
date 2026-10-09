// [tool_4 translate]: solver answer sets (formal atoms) -> transformation rules.
import type { Rule } from '../types';

const POS: Record<string, { dx: number; dy: number }> = {
  above: { dx: 0, dy: -50 },
  below: { dx: 0, dy: 45 },
  left: { dx: -90, dy: -10 },
  right: { dx: 40, dy: -10 },
};

/** Atom names look like `apply(topn(5))`; strip the wrapper. */
export const atomName = (a: string) => (a.startsWith('apply(') ? a.slice(6, -1) : a);

export function atomToRules(raw: string): Rule[] {
  const atom = atomName(raw);
  const m = /^([a-z_]+)(?:\((.*)\))?$/.exec(atom);
  if (!m) throw new Error(`cannot translate atom ${atom}`);
  const [, name, arg] = m;
  const r = (rule: Omit<Rule, 'atom'>): Rule => ({ ...rule, atom });
  switch (name) {
    // ---- high-level (exploration) ----
    case 'transpose':
      return [r({ specifier: 'axes', action: 'transpose' })];
    case 'topn':
      return [r({ specifier: 'data', action: 'filter', option: { topN: Number(arg) } })];
    case 'legend':
      return arg === 'remove'
        ? [r({ specifier: 'legend', action: 'remove' })]
        : [r({ specifier: 'legend', action: 'modify', option: { orient: arg } })];
    case 'direct_labels':
    case 'value_labels':
      return [r({ specifier: 'mark.label', action: 'add' })];
    case 'annotations':
      return arg === 'remove'
        ? [r({ specifier: 'annotation.*', action: 'remove' })]
        : [r({ specifier: 'annotation.*', action: 'reposition', option: { to: 'caption' } })];
    case 'chart':
      return [r({ specifier: 'mark', action: 'modify', option: { type: arg, points: false } })];
    case 'rotate_labels':
      return [r({ specifier: 'axis.x.labels', action: 'modify', option: { angle: -90 } })];
    // ---- low-level (alteration) ----
    case 'annotation_pos':
      return [r({ specifier: 'annotation.*', action: 'reposition', option: POS[arg!] })];
    case 'connector':
      return [r({ specifier: 'annotation.*.connector', action: 'remove' })];
    case 'annotation_font':
      return [r({ specifier: 'annotation.*', action: 'modify', option: { fontSize: 10 } })];
    case 'label_limit':
      return [r({ specifier: 'axis.x.labels', action: 'modify', option: { limit: 60 } })];
    case 'label_font':
      return [r({ specifier: 'axis.*.labels', action: 'modify', option: { fontSize: 9 } })];
    case 'grid':
      return [r({ specifier: 'axis.*.grid', action: 'remove' })];
    case 'axis_titles':
      return [r({ specifier: 'axis.*.title', action: 'remove' })];
    case 'tooltip':
      return [r({ specifier: 'tooltip', action: 'add' })];
    case 'title_font':
      return [r({ specifier: 'title', action: 'modify', option: { fontSize: 12 } })];
    case 'ticks':
      return [r({ specifier: 'axis.y', action: 'modify', option: { tickCount: 3 } })];
    default:
      throw new Error(`unknown transformation ${atom}`);
  }
}

/** Order rules so structural changes come before cosmetic ones. */
const ORDER = ['mark', 'axes', 'data', 'legend', 'mark.label', 'annotation', 'axis', 'title', 'tooltip'];
export function answerSetToRules(atoms: string[]): Rule[] {
  const rules = atoms.flatMap(atomToRules);
  const rank = (r: Rule) => {
    const i = ORDER.findIndex((p) => r.specifier === p || r.specifier.startsWith(p));
    return i < 0 ? 99 : i;
  };
  return rules.sort((a, b) => rank(a) - rank(b));
}

/** Plain-language description of an atom for the UI. */
export function describeAtom(raw: string): string {
  const a = atomName(raw);
  const map: Record<string, string> = {
    transpose: 'Transpose axes',
    'topn(5)': 'Show top 5 only',
    'topn(10)': 'Show top 10 only',
    'legend(top)': 'Legend on top',
    'legend(bottom)': 'Legend at bottom',
    'legend(remove)': 'Remove legend',
    direct_labels: 'Label marks directly',
    value_labels: 'Add value labels',
    'annotations(remove)': 'Remove annotations',
    'annotations(caption)': 'Annotations → caption',
    'chart(line)': 'Use a line chart',
    'chart(bar)': 'Use a bar chart',
    rotate_labels: 'Rotate x labels',
    'annotation_pos(above)': 'Annotation above',
    'annotation_pos(below)': 'Annotation below',
    'annotation_pos(left)': 'Annotation left',
    'annotation_pos(right)': 'Annotation right',
    'connector(remove)': 'Drop connector lines',
    'annotation_font(small)': 'Smaller annotation text',
    label_limit: 'Truncate axis labels',
    'label_font(small)': 'Smaller axis labels',
    'grid(remove)': 'Remove gridlines',
    'axis_titles(remove)': 'Remove axis titles',
    'tooltip(add)': 'Add tooltips',
    'title_font(small)': 'Smaller title',
    'ticks(reduce)': 'Fewer ticks',
  };
  return map[a] ?? a;
}
