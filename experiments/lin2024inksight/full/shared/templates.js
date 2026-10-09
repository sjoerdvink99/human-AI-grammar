// tool_3 — template-based natural language generation module.

export function fmt(v) {
  if (v == null || Number.isNaN(v)) return 'n/a';
  const a = Math.abs(v);
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return Number(v.toFixed(digits)).toLocaleString('en-US', { maximumFractionDigits: digits });
}
const pct = (v) => `${fmt(v)}%`;
const ord = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

const TEMPLATES = {
  value: (p) => `${p.item} has a ${p.measure} of ${fmt(p.value)}.`,
  rank: (p) =>
    p.rank === 1
      ? `${p.item} has the highest ${p.measure}${p.scope ? ` within ${p.scope}` : ''} among ${p.n} items.`
      : p.rank === p.n
        ? `${p.item} has the lowest ${p.measure}${p.scope ? ` within ${p.scope}` : ''} among ${p.n} items.`
        : `${p.item} ranks ${ord(p.rank)} of ${p.n} in ${p.measure}${p.scope ? ` within ${p.scope}` : ''}.`,
  difference: (p) =>
    `${p.high} (${fmt(p.highValue)}) exceeds ${p.low} (${fmt(p.lowValue)}) in ${p.measure} by ${fmt(p.diff)}` +
    (p.ratio && Number.isFinite(p.ratio) ? `, ${fmt(p.ratio)} times as much.` : '.'),
  extreme: (p) =>
    `Among the ${p.n} selected items, ${p.max} has the highest ${p.measure} (${fmt(p.maxValue)}) and ${p.min} the lowest (${fmt(p.minValue)}).`,
  trend: (p) => {
    const who = p.series ? `${p.series}'s ${p.measure}` : `${p.measure[0].toUpperCase()}${p.measure.slice(1)}`;
    if (p.direction === 'fluctuating') {
      return `${who} fluctuates from ${p.from} to ${p.to}, peaking at ${fmt(p.peakValue)} in ${p.peak}.`;
    }
    const verb = p.direction === 'increasing' ? 'increases' : 'decreases';
    return `${who} ${verb} from ${fmt(p.startValue)} in ${p.from} to ${fmt(p.endValue)} in ${p.to}` +
      (p.pct != null ? ` (${p.change >= 0 ? '+' : ''}${pct(p.pct)}).` : '.');
  },
  aggregate: (p) =>
    p.additive
      ? `The ${p.n} selected items total ${fmt(p.sum)} in ${p.measure}, averaging ${fmt(p.mean)}.`
      : `The ${p.n} selected items average ${fmt(p.mean)} in ${p.measure}.`,
  proportion: (p) => `Together they account for ${pct(p.share * 100)} of the total ${p.measure} (${fmt(p.part)} of ${fmt(p.total)}).`,
  distribution: (p) =>
    p.xField
      ? `The ${p.n} selected points span ${p.xField} ${fmt(p.xMin)}–${fmt(p.xMax)} and ${p.measure} ${fmt(p.yMin)}–${fmt(p.yMax)}.`
      : `The ${p.measure} of the ${p.n} selected items ranges from ${fmt(p.yMin)} to ${fmt(p.yMax)}.`,
  outlier: (p) =>
    `${p.outliers.map((o) => `${o.item} (${fmt(o.value)})`).join(', ')} ${p.outliers.length > 1 ? 'stand' : 'stands'} out from the selection's average ${p.measure} of ${fmt(p.mean)}.`,
  correlation: (p) => {
    const a = Math.abs(p.r);
    const strength = a >= 0.7 ? 'strong' : a >= 0.4 ? 'moderate' : 'weak';
    const dir = p.r >= 0 ? 'positive' : 'negative';
    return `Within the ${p.n} selected points, ${p.xField} and ${p.yField} show a ${strength} ${dir} correlation (r = ${fmt(p.r)}).`;
  },
};

/** [tool_3 translate] data_facts_1* -> draft_texts_1* */
export function factsToText(facts) {
  return facts.map((f) => (TEMPLATES[f.type] ? TEMPLATES[f.type](f.params) : null)).filter(Boolean);
}

/** [tool_3 translate] comparison_facts_1* -> comparison_drafts_1* */
export function comparisonsToText(cfacts) {
  return cfacts.map((c) => {
    const scope =
      c.kind === 'same_group'
        ? `other ${c.xField} values of ${c.group}`
        : c.kind === 'same_x'
          ? `other ${c.colorField} values in ${c.xValue}`
          : 'all other items in the chart';
    const position =
      c.rank === 1 ? `the highest of ${c.n}` : c.rank === c.n ? `the lowest of ${c.n}` : `${ord(c.rank)} of ${c.n}`;
    const rel = c.pct == null ? '' : `, ${pct(Math.abs(c.pct))} ${c.diff >= 0 ? 'above' : 'below'} their average of ${fmt(c.othersMean)}`;
    return `Compared with ${scope}, ${c.item} (${c.measure} ${fmt(c.value)}) ranks ${position}${rel}.`;
  });
}
