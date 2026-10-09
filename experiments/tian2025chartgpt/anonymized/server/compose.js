// tool_2 compose: chart step record (r6 / r11_3) -> Vega-Lite spec (r7 / r12).
// tool_2 translate (P4): spec (r12) <-> property record (r16).
import { COUNT_FIELD, CHANNELS } from './steps.js';

const OP_TO_PRED = { '==': 'equal', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte', oneOf: 'oneOf' };
const PRED_TO_OP = Object.fromEntries(Object.entries(OP_TO_PRED).map(([a, b]) => [b, a]));

export const tableUrl = (tableId) => `/api/tables/${encodeURIComponent(tableId)}/rows`;

function filterTransform(f) {
  if (f.op === '!=') return { filter: { not: { field: f.field, equal: f.value } } };
  return { filter: { field: f.field, [OP_TO_PRED[f.op]]: f.value } };
}

const discrete = (t) => t === 'nominal' || t === 'ordinal';

export function composeSpec(steps, meta, { title } = {}) {
  const typeOf = (f) => meta.columns.find((c) => c.name === f)?.type || 'nominal';
  const agg = steps.aggregate || { op: 'none', field: null };
  const enc = {};
  for (const ch of CHANNELS) {
    const f = steps.encoding?.[ch];
    if (!f) continue;
    if (f === COUNT_FIELD) enc[ch] = { aggregate: 'count', type: 'quantitative', title: 'Count' };
    else if (agg.op !== 'none' && agg.op !== 'count' && f === agg.field) enc[ch] = { field: f, type: 'quantitative', aggregate: agg.op };
    else {
      let type = typeOf(f);
      if (ch === 'column' && type === 'quantitative') type = 'ordinal';
      enc[ch] = { field: f, type };
      const c = meta.columns.find((x) => x.name === f);
      // Year-like integers: no thousands separator on the axis.
      if (type === 'quantitative' && ['x', 'y'].includes(ch) && /year/i.test(f) && c && c.min >= 1000 && c.max <= 3000) enc[ch].axis = { format: 'd' };
    }
  }
  const s = steps.sort;
  if (s && s.channel !== 'none' && enc[s.channel]) {
    const other = s.channel === 'x' ? 'y' : 'x';
    const sign = s.order === 'descending' ? '-' : '';
    // s.channel is the axis whose values set the order. A quantitative key orders the discrete
    // axis opposite it (e.g. tallest bars first); a discrete key orders by its own labels.
    if (!discrete(enc[s.channel].type) && enc[other] && discrete(enc[other].type)) enc[other].sort = `${sign}${s.channel}`;
    else enc[s.channel].sort = s.order;
  }
  // Means, medians, minima and maxima must not be stacked.
  if (['mean', 'median', 'min', 'max'].includes(agg.op) && enc.color) {
    for (const ch of ['x', 'y']) if (enc[ch]?.aggregate) enc[ch].stack = null;
  }
  const spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    title: title || undefined,
    data: { url: tableUrl(meta.table) },
    mark: { type: steps.mark || 'point', tooltip: true },
    encoding: enc,
    width: enc.column ? 110 : 'container',
    height: 220,
  };
  const transform = (steps.filters || []).map(filterTransform);
  if (transform.length) spec.transform = transform;
  if (!spec.title) delete spec.title;
  return spec;
}

/** tool_2 translate: r12 (spec) -> r16 (property record). */
export function specToProps(spec) {
  const encoding = {};
  for (const ch of CHANNELS) {
    const e = spec.encoding?.[ch];
    encoding[ch] = e
      ? { field: e.aggregate === 'count' && !e.field ? COUNT_FIELD : e.field, type: e.type || 'nominal', aggregate: e.aggregate || 'none', sort: typeof e.sort === 'string' ? e.sort : 'none', format: e.axis?.format || '' }
      : { field: '', type: 'nominal', aggregate: 'none', sort: 'none' };
  }
  const filters = (spec.transform || []).filter((t) => t.filter).map(({ filter: p }) => {
    if (p.not) return { field: p.not.field, op: '!=', value: p.not.equal };
    const key = Object.keys(PRED_TO_OP).find((k) => k in p);
    return { field: p.field, op: PRED_TO_OP[key] || '==', value: p[key] };
  });
  return {
    mark: typeof spec.mark === 'string' ? spec.mark : spec.mark?.type || 'point',
    title: typeof spec.title === 'string' ? spec.title : '',
    height: typeof spec.height === 'number' ? spec.height : 220,
    encoding,
    filters,
  };
}

/** tool_2 translate: r16_2 (property record) -> r12_3 (spec). */
export function propsToSpec(props, tableId) {
  const encoding = {};
  for (const ch of CHANNELS) {
    const e = props.encoding?.[ch];
    if (!e || !e.field) continue;
    const out = e.field === COUNT_FIELD ? { aggregate: 'count', type: 'quantitative', title: 'Count' } : { field: e.field, type: e.type || 'nominal' };
    if (e.field !== COUNT_FIELD && e.aggregate && e.aggregate !== 'none') out.aggregate = e.aggregate;
    if (e.sort && e.sort !== 'none') out.sort = e.sort;
    if (e.format) out.axis = { format: e.format };
    if (['mean', 'median', 'min', 'max'].includes(out.aggregate) && props.encoding?.color?.field) out.stack = null;
    encoding[ch] = out;
  }
  const spec = {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    data: { url: tableUrl(tableId) },
    mark: { type: props.mark || 'point', tooltip: true },
    encoding,
    width: encoding.column ? 110 : 'container',
    height: Number(props.height) || 220,
  };
  if (props.title) spec.title = props.title;
  const transform = (props.filters || []).filter((f) => f.field).map(filterTransform);
  if (transform.length) spec.transform = transform;
  return spec;
}
