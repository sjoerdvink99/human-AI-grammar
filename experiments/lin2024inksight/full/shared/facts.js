// tool_2 — data fact recommendation algorithms.
// Deterministic; shared by the browser and the tests.

export const FACT_TYPES = [
  'value', 'rank', 'difference', 'extreme', 'trend', 'aggregate',
  'proportion', 'distribution', 'outlier', 'correlation',
];

const MAX_FACTS = 4;
const MIN_SCORE = 0.3;

// ---------- helpers ----------
export function fields(spec) {
  const e = spec.encoding || {};
  return {
    x: e.x?.field,
    xType: e.x?.type || 'nominal',
    y: e.y?.field,
    color: e.color?.field,
    label: e.label?.field,
  };
}

const num = (v) => (typeof v === 'number' ? v : Number(v));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const std = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

export function itemLabel(spec, row) {
  const f = fields(spec);
  if (f.label && row[f.label] != null) return String(row[f.label]);
  if (spec.mark === 'point') return `(${row[f.x]}, ${row[f.y]})`;
  return f.color ? `${row[f.color]} in ${row[f.x]}` : String(row[f.x]);
}

function xOrder(spec) {
  const f = fields(spec);
  const values = [...new Set(spec.data.map((r) => r[f.x]))];
  if (f.xType === 'quantitative' || f.xType === 'temporal') {
    values.sort((a, b) => (f.xType === 'temporal' ? new Date(a) - new Date(b) : num(a) - num(b)));
  }
  return values; // nominal/ordinal keep data order
}

function groupsOf(spec, rows) {
  const f = fields(spec);
  if (!f.color) return ['__all__'];
  return [...new Set(rows.map((r) => r[f.color]))];
}

function pearson(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Process 2 applies when one item is selected in a chart with several colour groups over a categorical axis. */
export function isAmbiguousComparison(spec, subset) {
  const f = fields(spec);
  return (
    subset.length === 1 &&
    !!f.color &&
    spec.mark !== 'point' &&
    groupsOf(spec, spec.data).length > 1
  );
}

// ---------- [tool_2 select] ----------
/** chart_spec_1 + sketch_1 + data_subset_1 -> fact_types_1* */
export function selectFactTypes(spec, subset, sketchType = 'closed') {
  const n = subset.length;
  if (n === 0) return [];
  const f = fields(spec);
  if (spec.mark === 'point') {
    if (n === 1) return ['value', 'rank'];
    if (n === 2) return ['difference'];
    return ['correlation', 'distribution', 'aggregate', 'outlier'];
  }
  if (n === 1) return ['value', 'rank'];
  if (n === 2) return ['difference', 'proportion'];
  const types = ['extreme', 'aggregate'];
  const ordered = spec.mark === 'line' || ['ordinal', 'temporal', 'quantitative'].includes(f.xType);
  if (ordered && groupsOf(spec, subset).length === 1 && new Set(subset.map((r) => r[f.x])).size >= 3) {
    types.unshift('trend');
  }
  if (spec.mark === 'bar') types.push('proportion');
  if (n >= 5) types.push('outlier');
  if (sketchType === 'open' && !types.includes('trend')) types.push('distribution');
  return types;
}

// ---------- [tool_2 extract] ----------
/** chart_spec_1 + data_subset_1 + fact_types_1* -> data_facts_1* (filtered and ranked by score) */
export function extractFacts(spec, subset, factTypes) {
  const f = fields(spec);
  const facts = [];
  const ys = subset.map((r) => num(r[f.y]));
  const label = (r) => itemLabel(spec, r);
  const base = { measure: f.y };

  for (const type of factTypes) {
    if (type === 'value' && subset.length === 1) {
      facts.push({ type, score: 1, params: { ...base, item: label(subset[0]), value: ys[0] } });
    }
    if (type === 'rank' && subset.length === 1) {
      const row = subset[0];
      const pool = f.color && spec.mark !== 'point' ? spec.data.filter((r) => r[f.color] === row[f.color]) : spec.data;
      const sorted = [...pool].sort((a, b) => num(b[f.y]) - num(a[f.y]));
      const rank = sorted.findIndex((r) => r === spec.data[row._i]) + 1;
      const n = sorted.length;
      const score = rank === 1 || rank === n ? 0.9 : 0.4;
      facts.push({
        type, score,
        params: { ...base, item: label(row), rank, n, scope: f.color && spec.mark !== 'point' ? String(row[f.color]) : null },
      });
    }
    if (type === 'difference' && subset.length === 2) {
      const [a, b] = subset[0][f.y] >= subset[1][f.y] ? [subset[0], subset[1]] : [subset[1], subset[0]];
      const va = num(a[f.y]);
      const vb = num(b[f.y]);
      facts.push({
        type, score: 0.95,
        params: { ...base, high: label(a), low: label(b), highValue: va, lowValue: vb, diff: va - vb, ratio: vb ? va / vb : null },
      });
    }
    if (type === 'extreme' && subset.length >= 2) {
      let maxI = 0, minI = 0;
      ys.forEach((v, i) => { if (v > ys[maxI]) maxI = i; if (v < ys[minI]) minI = i; });
      facts.push({
        type, score: 0.8,
        params: { ...base, max: label(subset[maxI]), maxValue: ys[maxI], min: label(subset[minI]), minValue: ys[minI], n: subset.length },
      });
    }
    if (type === 'trend') {
      const order = xOrder(spec);
      const rows = [...subset].sort((a, b) => order.indexOf(a[f.x]) - order.indexOf(b[f.x]));
      const t = rows.map((_, i) => i);
      const v = rows.map((r) => num(r[f.y]));
      const r = pearson(t, v);
      const first = v[0];
      const last = v[v.length - 1];
      const change = last - first;
      const pct = first ? (change / Math.abs(first)) * 100 : null;
      let peakI = 0;
      v.forEach((y, i) => { if (y > v[peakI]) peakI = i; });
      const direction = Math.abs(r) < 0.5 ? 'fluctuating' : r > 0 ? 'increasing' : 'decreasing';
      facts.push({
        type, score: Math.max(0.5, r * r),
        params: {
          ...base, direction, from: String(rows[0][f.x]), to: String(rows[rows.length - 1][f.x]),
          startValue: first, endValue: last, change, pct,
          peak: direction === 'fluctuating' ? String(rows[peakI][f.x]) : null, peakValue: v[peakI],
          series: f.color ? String(rows[0][f.color]) : null,
        },
      });
    }
    if (type === 'aggregate' && subset.length >= 2) {
      facts.push({
        type, score: spec.mark === 'point' ? 0.35 : 0.5,
        params: { ...base, n: subset.length, sum: ys.reduce((s, v) => s + v, 0), mean: mean(ys), additive: spec.mark === 'bar' },
      });
    }
    if (type === 'proportion' && ys.every((v) => v >= 0)) {
      const total = spec.data.reduce((s, r) => s + num(r[f.y]), 0);
      const part = ys.reduce((s, v) => s + v, 0);
      if (total > 0) {
        const share = part / total;
        facts.push({ type, score: share > 0.25 ? 0.7 : 0.45, params: { ...base, n: subset.length, part, total, share } });
      }
    }
    if (type === 'distribution') {
      const xs = subset.map((r) => num(r[f.x]));
      facts.push({
        type, score: 0.4,
        params: {
          ...base, n: subset.length, xField: spec.mark === 'point' ? f.x : null,
          xMin: Math.min(...xs), xMax: Math.max(...xs), yMin: Math.min(...ys), yMax: Math.max(...ys),
        },
      });
    }
    if (type === 'outlier' && subset.length >= 5) {
      const m = mean(ys);
      const s = std(ys);
      if (s > 0) {
        const outs = subset
          .map((r, i) => ({ item: label(r), value: ys[i], z: (ys[i] - m) / s }))
          .filter((o) => Math.abs(o.z) >= 2);
        if (outs.length) facts.push({ type, score: 0.75, params: { ...base, mean: m, outliers: outs.slice(0, 3) } });
      }
    }
    if (type === 'correlation' && subset.length >= 3) {
      const xs = subset.map((r) => num(r[f.x]));
      const r = pearson(xs, ys);
      facts.push({ type, score: Math.abs(r), params: { xField: f.x, yField: f.y, r, n: subset.length } });
    }
  }
  return facts
    .filter((fa) => fa.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_FACTS);
}

// ---------- Process 2: ambiguous comparisons ----------
/** [tool_2 expand] chart_spec_1 + sketch_1 + data_subset_1 -> comparison_options_1* */
export function expandComparisons(spec, subset) {
  const f = fields(spec);
  const target = subset[0];
  const tRow = spec.data[target._i];
  const withIdx = spec.data.map((r, i) => ({ ...r, _i: i }));
  return [
    {
      kind: 'same_group',
      description: `other ${f.x} values of ${target[f.color]}`,
      target, others: withIdx.filter((r) => r[f.color] === tRow[f.color] && r._i !== target._i),
    },
    {
      kind: 'same_x',
      description: `other ${f.color} values at ${target[f.x]}`,
      target, others: withIdx.filter((r) => r[f.x] === tRow[f.x] && r._i !== target._i),
    },
    {
      kind: 'all',
      description: 'all other items in the chart',
      target, others: withIdx.filter((r) => r._i !== target._i),
    },
  ].filter((o) => o.others.length > 0);
}

/** [tool_2 extract] comparison_options_1* -> comparison_facts_1* */
export function extractComparisonFacts(spec, options) {
  const f = fields(spec);
  return options.map((o) => {
    const v = num(o.target[f.y]);
    const pool = [o.target, ...o.others];
    const sorted = [...pool].sort((a, b) => num(b[f.y]) - num(a[f.y]));
    const rank = sorted.findIndex((r) => r._i === o.target._i) + 1;
    const otherVals = o.others.map((r) => num(r[f.y]));
    const m = mean(otherVals);
    const top = sorted[0] === o.target ? sorted[1] : sorted[0];
    return {
      kind: o.kind,
      measure: f.y,
      item: itemLabel(spec, o.target),
      group: f.color ? String(o.target[f.color]) : null,
      xValue: String(o.target[f.x]),
      xField: f.x,
      colorField: f.color,
      value: v,
      rank,
      n: pool.length,
      othersMean: m,
      diff: v - m,
      pct: m ? ((v - m) / Math.abs(m)) * 100 : null,
      reference: top ? { item: itemLabel(spec, top), value: num(top[f.y]) } : null,
      memberIndices: pool.map((r) => r._i),
    };
  });
}
