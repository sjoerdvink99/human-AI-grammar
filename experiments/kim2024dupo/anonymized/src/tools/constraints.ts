// Shared constraint definitions used by tool_2 (knowledge base) and tool_3 (solver).
import type { Channel, Encoding, FieldType, HardConstraint, Mark, SoftConstraint, Weights } from '../types';

export interface FieldInfo {
  name: string;
  type: FieldType;
  cardinality: number;
}

export const isDiscrete = (e: Encoding) => e.type === 'nominal' || e.type === 'ordinal' || e.bin;
export const isContinuousQ = (e: Encoding) => e.type === 'quantitative' && !e.bin;
const isFacet = (c: Channel) => c === 'row' || c === 'column';

/** Constraints that can be checked as soon as one encoding is assigned (used for pruning). */
export function checkEncodingLocal(
  e: Encoding,
  card: number,
  enabled: Record<HardConstraint, boolean>,
): HardConstraint | 'count_iff_star' | null {
  if ((e.field === '*') !== (e.aggregate === 'count')) return 'count_iff_star';
  if (e.field === '*' && e.bin) return 'count_iff_star';
  if (enabled.aggregate_only_quantitative && ['mean', 'sum', 'median'].includes(e.aggregate) && e.type !== 'quantitative')
    return 'aggregate_only_quantitative';
  if (enabled.bin_only_quantitative && e.bin && e.type !== 'quantitative') return 'bin_only_quantitative';
  if (enabled.no_bin_and_aggregate && e.bin && e.aggregate !== 'none') return 'no_bin_and_aggregate';
  if (enabled.shape_low_cardinality && e.channel === 'shape' && (!(e.type === 'nominal' || e.type === 'ordinal') || e.bin || card > 6))
    return 'shape_low_cardinality';
  if (enabled.size_not_nominal && e.channel === 'size' && e.type === 'nominal') return 'size_not_nominal';
  if (enabled.facet_discrete && isFacet(e.channel) && (!isDiscrete(e) || (!e.bin && card > 12))) return 'facet_discrete';
  return null;
}

/** All hard constraints on a complete chart. Returns the first violated one or null. */
export function checkHard(
  mark: Mark,
  encs: Encoding[],
  cards: Record<string, number>,
  enabled: Record<HardConstraint, boolean>,
): string | null {
  if (encs.length === 0) return 'empty';
  for (const e of encs) {
    const local = checkEncodingLocal(e, cards[e.field] ?? 0, enabled);
    if (local) return local;
  }
  const chans = encs.map((e) => e.channel);
  if (new Set(chans).size !== chans.length) {
    if (enabled.no_duplicate_channel) return 'no_duplicate_channel';
    return 'duplicate_channel_invalid'; // Vega-Lite cannot express two fields on one channel
  }
  const by = (c: Channel) => encs.find((e) => e.channel === c);
  const x = by('x');
  const y = by('y');
  if (enabled.needs_position && !x && !y) return 'needs_position';
  if (enabled.facet_needs_position && encs.some((e) => isFacet(e.channel)) && !x && !y) return 'facet_needs_position';
  const aggregated = encs.some((e) => e.aggregate !== 'none');
  if (enabled.aggregate_consistency && aggregated && encs.some((e) => isContinuousQ(e) && e.aggregate === 'none'))
    return 'aggregate_consistency';
  if (enabled.count_needs_group && encs.some((e) => e.aggregate === 'count')) {
    if (!encs.some((e) => e.aggregate === 'none' && (isDiscrete(e) || e.type === 'temporal'))) return 'count_needs_group';
  }
  if (enabled.line_area_need_xy && (mark === 'line' || mark === 'area') && (!x || !y)) return 'line_area_need_xy';
  if (enabled.bar_needs_discrete_and_continuous && mark === 'bar') {
    if (!x || !y) return 'bar_needs_discrete_and_continuous';
    const ok = (a: Encoding, b: Encoding) => (isDiscrete(a) || a.type === 'temporal') && isContinuousQ(b);
    if (!ok(x, y) && !ok(y, x)) return 'bar_needs_discrete_and_continuous';
  }
  if (enabled.rect_needs_discrete_xy && mark === 'rect' && (!x || !y || !isDiscrete(x) || !isDiscrete(y)))
    return 'rect_needs_discrete_xy';
  return null;
}

/**
 * Static soft-constraint violations. Monotone: adding encodings never removes a violation,
 * so the cost of a partial chart is a lower bound used by the solver's branch and bound.
 */
export function staticViolations(
  mark: Mark,
  encs: Encoding[],
  cards: Record<string, number>,
  extraCount: number,
): Partial<Record<SoftConstraint, number>> {
  const v: Partial<Record<SoftConstraint, number>> = {};
  const add = (k: SoftConstraint, n = 1) => {
    if (n > 0) v[k] = (v[k] ?? 0) + n;
  };
  const by = (c: Channel) => encs.find((e) => e.channel === c);
  add('aggregate', encs.filter((e) => ['mean', 'sum', 'median'].includes(e.aggregate)).length);
  add('count', encs.filter((e) => e.aggregate === 'count').length);
  add('bin', encs.filter((e) => e.bin).length);
  if (by('color')) add('color_used');
  if (by('size')) add('size_used');
  if (by('shape')) add('shape_used');
  add('facet_used', encs.filter((e) => isFacet(e.channel)).length);
  const color = by('color');
  if (color && (isContinuousQ(color) || color.type === 'temporal')) add('continuous_on_color');
  if (color && isDiscrete(color) && !color.bin && (cards[color.field] ?? 0) > 10) add('high_cardinality_color');
  const x = by('x');
  const y = by('y');
  if (y && x && isDiscrete(y) && !isDiscrete(x)) add('discrete_on_y');
  add('temporal_not_on_x', encs.filter((e) => e.type === 'temporal' && e.channel !== 'x').length);
  if ((mark === 'line' || mark === 'area') && x && !(x.type === 'temporal' || x.type === 'ordinal' || x.bin))
    add('line_without_order');
  if (mark === 'tick') add('mark_tick');
  if (mark === 'rect') add('mark_rect');
  if (mark === 'area') add('mark_area');
  if (mark === 'point' && encs.some((e) => e.aggregate !== 'none')) add('point_on_aggregate');
  if (mark === 'bar' && !encs.some((e) => e.aggregate !== 'none') && ((x && isContinuousQ(x)) || (y && isContinuousQ(y))))
    add('bar_unaggregated');
  if ((mark === 'line' || mark === 'area') && x && (x.bin || x.type === 'ordinal') && !encs.some((e) => e.aggregate !== 'none'))
    add('bar_unaggregated');
  add('extra_field', extraCount);
  return v;
}

export function weightedCost(v: Partial<Record<SoftConstraint, number>>, w: Partial<Weights>): number {
  let c = 0;
  for (const [k, n] of Object.entries(v)) c += (w[k as SoftConstraint] ?? 0) * (n ?? 0);
  return c;
}
