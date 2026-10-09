// [tool_2 compose]: design + device + constraints -> logic program for the ASP solver (tool_3).
import type { Constraints, Dataset, Design, Device } from '../types';
import { avgLabelLength, categoryCount } from '../render/dataUtils';
import { isPortrait, isSmall } from '../data/devices';
import { atomName } from '../grammar/translate';

function designFacts(d: Design, data: Dataset, device: Device): string[] {
  const f: string[] = [];
  f.push(`device(${device.width},${device.height}).`);
  if (isSmall(device)) f.push('small.');
  if (isPortrait(device)) f.push('portrait.');
  f.push(`chart(${d.chartType}).`);
  f.push(`x_type(${d.x.type}).`);
  f.push(`n_cat(${categoryCount(d, data)}).`);
  f.push(`avg_label(${Math.round(avgLabelLength(d, data))}).`);
  if (d.color) f.push('has_color.');
  if (d.transposed) f.push('transposed.');
  if (d.legend.visible && d.color) f.push('legend_visible.', `legend_orient(${d.legend.orient}).`);
  if (d.directLabels) f.push('direct_labels_on.');
  if (d.axisX.labelAngle === 0) f.push('label_angle_zero.');
  if (d.axisX.labelLimit > 0) f.push('label_limited.');
  if (d.axisX.labelFontSize <= 9) f.push('label_font_small.');
  if (d.axisX.grid || d.axisY.grid) f.push('grid_on.');
  if (d.axisX.titleVisible || d.axisY.titleVisible) f.push('axis_titles_on.');
  if (d.tooltip) f.push('tooltip_on.');
  if (d.title.visible) f.push('title_visible.');
  if (d.title.fontSize > 12) f.push('title_font_big.');
  if (d.axisY.tickCount !== null && d.axisY.tickCount <= 3) f.push('ticks_reduced.');
  if (d.dataFilter.topN) f.push(`topn_on(${d.dataFilter.topN}).`);
  for (const a of d.annotations.filter((a) => a.visible)) {
    f.push(`annotation(${a.id}).`);
    if (a.connector) f.push('annotation_connector.');
    if (a.fontSize > 10) f.push('ann_font_big.');
  }
  return f;
}

function constraintFacts(c: Constraints): string[] {
  const f = [`max_trans(${c.maxTransformations}).`];
  if (c.allowTranspose) f.push('allow(transpose).');
  if (c.allowDataReduction) f.push('allow(data_reduction).');
  if (c.allowRemoveAnnotations) f.push('allow(remove_annotations).');
  if (c.allowRemoveLegend) f.push('allow(remove_legend).');
  if (c.allowChartTypeChange) f.push('allow(chart_change).');
  c.excluded.forEach((e, i) => {
    if (e.kind === 'single') e.atoms.forEach((a) => f.push(`excluded(${atomName(a)}).`));
    else {
      e.atoms.forEach((a) => f.push(`excluded_combo(h${i},${atomName(a)}).`));
      f.push(`combo_size(h${i},${e.atoms.length}).`);
    }
  });
  return f;
}

const COMMON = `
categorical_x :- x_type(nominal).
categorical_x :- x_type(ordinal).
annotation_visible :- annotation(_).

{ apply(T) : cand(T) }.
n_applied(N) :- N = #count { T : apply(T) }.
:- n_applied(N), N < 1.
:- n_applied(N), max_trans(M), N > M.

% user constraints: excluded transformations and excluded combinations
:- apply(T), excluded(T).
:- combo_size(C,K), #count { T : apply(T), excluded_combo(C,T) } = K, n_applied(K).
#show apply/1.
`;

const EXPLORATION_RULES = `
% ---- high-level responsive transformations ----
cand(transpose) :- chart(bar), not transposed, allow(transpose).
cand(topn(5))  :- categorical_x, n_cat(N), N > 5, not topn_on(_), allow(data_reduction).
cand(topn(10)) :- categorical_x, n_cat(N), N > 10, not topn_on(_), allow(data_reduction).
cand(legend(top))    :- legend_visible, not legend_orient(top).
cand(legend(bottom)) :- legend_visible, not legend_orient(bottom).
cand(legend(remove)) :- legend_visible, allow(remove_legend).
cand(direct_labels)  :- not direct_labels_on.
cand(annotations(remove))  :- annotation_visible, allow(remove_annotations).
cand(annotations(caption)) :- annotation_visible.
cand(chart(line)) :- chart(bar), x_type(temporal), allow(chart_change).
cand(chart(bar))  :- chart(line), not has_color, allow(chart_change).
cand(rotate_labels) :- categorical_x, not transposed, label_angle_zero.

% at most one option per group
group(legend(top),legend). group(legend(bottom),legend). group(legend(remove),legend).
group(topn(5),topn). group(topn(10),topn).
group(annotations(remove),ann). group(annotations(caption),ann).
group(chart(line),chart). group(chart(bar),chart).
:- group(_,G), #count { T : apply(T), group(T,G) } > 1.
:- apply(rotate_labels), apply(transpose).

final_line :- chart(line), not apply(chart(bar)).
final_line :- apply(chart(line)).
final_bar  :- chart(bar), not apply(chart(line)).
final_bar  :- apply(chart(bar)).

% insight preservation: color series must stay identifiable
:- apply(legend(remove)), has_color, not apply(direct_labels).
:- apply(direct_labels), has_color, not final_line.
:- apply(direct_labels), has_color, legend_visible, not apply(legend(remove)).
:- apply(direct_labels), not has_color, not final_bar.

% device fit: a right-side legend does not fit a small screen
:- small, legend_visible, legend_orient(right),
   not apply(legend(top)), not apply(legend(bottom)), not apply(legend(remove)).
% device fit: crowded category axis must be resolved
crowded :- categorical_x, not transposed, n_cat(N), avg_label(L), device(W,_), N * L * 6 > W.
:- crowded, not apply(transpose), not apply(topn(_)), not apply(rotate_labels).
`;

const ALTERATION_RULES = `
% ---- low-level alterations: text placement, labels, references, tooltips ----
pos(above;below;left;right).
cand(annotation_pos(P)) :- annotation_visible, pos(P).
cand(connector(remove)) :- annotation_connector.
cand(annotation_font(small)) :- ann_font_big.
cand(label_limit) :- categorical_x, avg_label(L), L > 6, not label_limited.
cand(label_font(small)) :- not label_font_small.
cand(grid(remove)) :- grid_on.
cand(axis_titles(remove)) :- axis_titles_on.
cand(tooltip(add)) :- not tooltip_on.
cand(title_font(small)) :- title_font_big.
cand(ticks(reduce)) :- not ticks_reduced.
cand(value_labels) :- chart(bar), not has_color, not direct_labels_on.

:- apply(annotation_pos(A)), apply(annotation_pos(B)), A != B.
% redundant: value labels make gridlines and ticks unnecessary, choose one way to read values
:- apply(value_labels), apply(ticks(reduce)).
:- apply(value_labels), apply(grid(remove)).
% redundant with the transformations of the focused suggestion
:- apply(T), in_focus(T).
% already shown alteration sets for this focus
:- shown_size(S,K), #count { T : apply(T), shown(S,T) } = K, n_applied(K).
`;

export function buildExplorationProgram(design: Design, data: Dataset, device: Device, c: Constraints): string {
  return [
    '% exploration_search: high-level responsive transformations',
    '% ---- facts: working design + target device ----',
    ...designFacts(design, data, device),
    '% ---- facts: user constraints ----',
    ...constraintFacts(c),
    EXPLORATION_RULES,
    COMMON,
  ].join('\n');
}

export function buildAlterationProgram(
  focus: Design,
  focusAtoms: string[],
  shownSets: string[][],
  data: Dataset,
  device: Device,
  c: Constraints,
): string {
  const shown = shownSets.flatMap((s, i) => [
    ...s.map((a) => `shown(s${i},${atomName(a)}).`),
    `shown_size(s${i},${s.length}).`,
  ]);
  return [
    '% alteration_search: subtle changes to the focused suggestion',
    ...designFacts(focus, data, device),
    ...constraintFacts({ ...c, maxTransformations: 2 }),
    ...focusAtoms.map((a) => `in_focus(${atomName(a)}).`),
    ...shown,
    ALTERATION_RULES,
    COMMON,
  ].join('\n');
}
