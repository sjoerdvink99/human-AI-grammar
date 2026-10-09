// tool_2 compose: builds formal search programs (exploration_search, alteration_search).
import type { Atom, Constraints, Design, OperationFamily, SearchProgram } from '../types';
import { categoryAxis } from './rules';
import { dataStats } from './evaluate';

type Group = SearchProgram['groups'][number];

/** Choice groups that apply to a design (at most one atom per group). */
export function applicableGroups(design: Design): Group[] {
  const spec = design.spec as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const enc = spec.encoding;
  const cat = categoryAxis(spec);
  const catType = enc[cat]?.type;
  const stats = dataStats(design);
  const groups: Group[] = [];
  const portrait = design.device.height > design.device.width;
  if (catType === 'nominal' && cat === 'x' && portrait) groups.push({ name: 'orientation', family: 'transpose', atoms: ['transpose'] });
  if (cat === 'x') {
    if (catType === 'nominal') groups.push({ name: 'x_labels', family: 'axis', atoms: ['rotate_x(45)', 'rotate_x(90)'] });
    else groups.push({ name: 'x_labels', family: 'axis', atoms: ['ticks_x(4)', 'rotate_x(45)'] });
  }
  groups.push({ name: 'quant_axis', family: 'axis', atoms: ['qformat(compact)', 'qtitle(none)'] });
  if (enc.color && enc.color.legend !== null) groups.push({ name: 'legend', family: 'legend', atoms: ['legend(top)', 'legend(bottom)', 'legend(none)'] });
  if (spec.title) groups.push({ name: 'title', family: 'title', atoms: ['title(wrap)', 'title(small)', 'title(none)'] });
  groups.push({ name: 'aspect', family: 'layout', atoms: portrait ? ['aspect(tall)', 'aspect(square)'] : ['aspect(fill)', 'aspect(square)'] });
  if (catType === 'nominal' && stats.categories > 10) groups.push({ name: 'data', family: 'data', atoms: ['topn(10)', 'topn(5)'] });
  if (catType === 'temporal' && stats.categories > 12) groups.push({ name: 'data', family: 'data', atoms: ['time(quarter)', 'time(year)'] });
  const mark = typeof spec.mark === 'string' ? spec.mark : spec.mark.type;
  if (mark === 'line') groups.push({ name: 'mark', family: 'mark', atoms: ['mark(thin)'] });
  if (mark === 'point') groups.push({ name: 'mark', family: 'mark', atoms: ['mark(small)'] });
  groups.push({ name: 'text', family: 'text', atoms: ['text(small)'] });
  return groups;
}

const CONFLICTS: [Atom, Atom][] = [
  ['transpose', 'rotate_x(45)'],
  ['transpose', 'rotate_x(90)'],
  ['title(none)', 'text(small)'],
];

function programText(p: Omit<SearchProgram, 'text'>, header: string): string {
  const lines: string[] = [`% ${header}`];
  for (const g of p.groups) lines.push(`group(${g.name}, ${g.family}; ${g.atoms.join('; ')}).`);
  if (p.base.length) lines.push(`base(${p.base.join('; ')}).`);
  lines.push('{ choose(A) : group(G, _, A) } <= 1 :- group(G, _, _).');
  if (p.distance !== undefined) {
    lines.push(`:- #count{ G : differs(G) } != ${p.distance}.   % stay close to the focus`);
  } else {
    lines.push(`:- #count{ A : choose(A) } < ${p.minChanges}.`);
    lines.push(`:- #count{ A : choose(A) } > ${p.maxChanges}.`);
  }
  for (const [a, b] of p.conflicts) lines.push(`:- choose(${a}), choose(${b}).`);
  for (const e of p.excluded) lines.push(`:- ${e.split(' & ').map((a) => `choose(${a})`).join(', ')}.   % excluded`);
  lines.push('#show choose/1.');
  return lines.join('\n');
}

function filterByConstraints(groups: Group[], constraints: Constraints): Group[] {
  return groups.filter((g) => constraints.allowed[g.family as OperationFamily]);
}

/** P2 · [tool_2 compose]: working_design + target_device + constraints → exploration_search. */
export function composeExplorationSearch(working: Design, constraints: Constraints): SearchProgram {
  const groups = filterByConstraints(applicableGroups(working), constraints);
  const p = {
    kind: 'exploration' as const, groups, base: [], conflicts: CONFLICTS,
    excluded: constraints.excludedRules, minChanges: 1, maxChanges: constraints.maxChanges,
  };
  return { ...p, text: programText(p, `exploration search: adapt working design to ${working.device.name} (${working.device.width}×${working.device.height})`) };
}

/** P3 · [tool_2 compose]: source_design + exploration_focus + constraints → alteration_search. */
export function composeAlterationSearch(base: Design, focus: Design, constraints: Constraints): SearchProgram {
  const groups = filterByConstraints(applicableGroups(base), constraints);
  const p = {
    kind: 'alteration' as const, groups, base: focus.atoms, conflicts: CONFLICTS,
    excluded: constraints.excludedRules, minChanges: 1, maxChanges: Math.max(constraints.maxChanges, focus.atoms.length + 1), distance: 1,
  };
  return { ...p, text: programText(p, `alteration search around "${focus.label}"`) };
}
