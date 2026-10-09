import type { ChartSpec, ComparisonCard, ComparisonFact, ComparisonOption, DataSubset } from '../types';
import { isOrdered, seriesKey } from './layout';
import { fmt, pct } from './numbers';
import { mean } from './stats';
import { measureName, subjectLabel } from './subject';

/** indices of one series' rows in x order */
function seriesOrder(spec: ChartSpec, series: string): number[] {
  const domain = [...new Set(spec.data.map((r) => String(r[spec.x.field])))];
  const pos = (i: number) => {
    const v = spec.data[i][spec.x.field];
    return spec.x.type === 'nominal' ? domain.indexOf(String(v)) : Number(v);
  };
  return spec.data
    .map((_, i) => i)
    .filter((i) => seriesKey(spec, spec.data[i]) === series)
    .sort((a, b) => pos(a) - pos(b));
}

/**
 * Process 2 — [tool_2 expand]: chart_spec_1 + sketch_1 + data_subset_1 → comparison_options_1*.
 * Candidate things to compare the sketched subset with.
 */
export function expandComparisons(spec: ChartSpec, subset: DataSubset): ComparisonOption[] {
  if (subset.indices.length === 0) return [];
  const opts: ComparisonOption[] = [];
  const inSubset = new Set(subset.indices);
  const seriesInSubset = [...new Set(subset.rows.map((r) => seriesKey(spec, r)))];
  const single = seriesInSubset.length === 1;
  const lbl = (idx: number[]) => subjectLabel(spec, idx.map((i) => spec.data[i]));

  // 1. the rest of the same series (or the whole chart)
  const rest = spec.data
    .map((_, i) => i)
    .filter((i) => !inSubset.has(i) && seriesInSubset.includes(seriesKey(spec, spec.data[i])));
  if (rest.length) {
    const target = single && seriesInSubset[0] ? `the rest of ${seriesInSubset[0]}` : 'the rest of the chart';
    opts.push({ id: 'rest', kind: 'rest', label: `vs ${target}`, targetIndices: rest, targetLabel: target });
  }

  // 2/3. adjacent windows of equal length (ordered charts, one series)
  if (isOrdered(spec) && single) {
    const order = seriesOrder(spec, seriesInSubset[0]);
    const positions = subset.indices.map((i) => order.indexOf(i)).sort((a, b) => a - b);
    const first = positions[0];
    const last = positions[positions.length - 1];
    const len = last - first + 1;
    if (first - len >= 0) {
      const t = order.slice(first - len, first);
      opts.push({ id: 'previous', kind: 'previous', label: `vs previous period (${lbl(t)})`, targetIndices: t, targetLabel: lbl(t) });
    }
    if (last + len < order.length) {
      const t = order.slice(last + 1, last + 1 + len);
      opts.push({ id: 'next', kind: 'next', label: `vs following period (${lbl(t)})`, targetIndices: t, targetLabel: lbl(t) });
    }
  }

  // 4. the other series over the same x values
  if (spec.color && single) {
    const xsInSubset = subset.rows.map((r) => r[spec.x.field]);
    const lo = Math.min(...xsInSubset.map(Number));
    const hi = Math.max(...xsInSubset.map(Number));
    const xset = new Set(xsInSubset.map(String));
    const all = [...new Set(spec.data.map((r) => seriesKey(spec, r)))].filter((s) => s !== seriesInSubset[0]);
    for (const s of all) {
      const t = spec.data
        .map((_, i) => i)
        .filter((i) => {
          const r = spec.data[i];
          if (seriesKey(spec, r) !== s) return false;
          const xv = r[spec.x.field];
          return spec.x.type === 'nominal' ? xset.has(String(xv)) : Number(xv) >= lo && Number(xv) <= hi;
        });
      if (t.length) {
        const tl = spec.mark === 'point' ? `${s} in the same ${spec.x.title ?? spec.x.field} range` : lbl(t);
        opts.push({ id: `series-${s}`, kind: 'series', label: `vs ${s}`, targetIndices: t, targetLabel: tl });
      }
    }
  }
  return opts;
}

/** Process 2 — [tool_2 extract]: comparison_options_1* → comparison_facts_1* */
export function extractComparisonFacts(spec: ChartSpec, subset: DataSubset, options: ComparisonOption[]): ComparisonFact[] {
  const yf = spec.y.field;
  const sm = mean(subset.rows.map((r) => Number(r[yf])));
  return options.map((o) => {
    const tm = mean(o.targetIndices.map((i) => Number(spec.data[i][yf])));
    const diff = sm - tm;
    return {
      optionId: o.id,
      kind: o.kind,
      subjectLabel: subjectLabel(spec, subset.rows),
      targetLabel: o.targetLabel,
      measure: measureName(spec),
      subjectMean: sm,
      targetMean: tm,
      diff,
      pct: tm ? (diff / Math.abs(tm)) * 100 : null,
    };
  });
}

/** Process 2 — [tool_3 translate]: comparison_facts_1* → comparison_drafts_1* */
export function translateComparisons(facts: ComparisonFact[], subsetSize: number): string[] {
  return facts.map((f) => {
    const what = subsetSize === 1 ? `The ${f.measure} of ${f.subjectLabel}` : `The average ${f.measure} of ${f.subjectLabel}`;
    if (Math.abs(f.diff) < 1e-9) return `${what} (${fmt(f.subjectMean)}) equals that of ${f.targetLabel}.`;
    const dir = f.diff > 0 ? 'higher' : 'lower';
    const p = f.pct === null ? '' : `, a ${pct(Math.abs(f.pct))}% difference`;
    return `${what} (${fmt(f.subjectMean)}) is ${fmt(Math.abs(f.diff))} ${dir} than the average of ${f.targetLabel} (${fmt(f.targetMean)})${p}.`;
  });
}

/** Process 2 — [tool_4 compose]: comparison_texts_1* → comparison_cards_1* */
export function composeComparisonCards(options: ComparisonOption[], facts: ComparisonFact[], texts: string[]): ComparisonCard[] {
  return options.map((o, i) => ({ id: `${o.id}-${Date.now().toString(36)}`, optionId: o.id, label: o.label, text: texts[i], fact: facts[i] }));
}
