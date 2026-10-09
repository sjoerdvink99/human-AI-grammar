// Chart specification records (r20, r30, r20_2) and the deterministic tools that produce them.
// [tool_5 extract] (P2): r19 chart description (language) -> r20 spec (record)
// [tool_5 extract] (P5): r18_2 edited narrative (language) -> r30 spec (record)
// P6 human modify: r20 + edit form -> r20_2 + r35 (instruction record)

export const MARKS = ['bar', 'line', 'area', 'scatter', 'pie'];
export const AGGS = ['sum', 'mean', 'count', 'min', 'max'];

const norm = (s) => String(s).toLowerCase().replace(/_/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Find a column whose name (or name with spaces) matches the phrase. */
export function resolveField(phrase, columns) {
  if (!phrase) return null;
  const p = norm(phrase).replace(/^(the|total|average|mean|sum of|number of)\s+/, '');
  const exact = columns.find((c) => norm(c.name) === p);
  if (exact) return exact.name;
  const contained = columns.filter((c) => new RegExp(`\\b${escapeRe(norm(c.name))}\\b`).test(p));
  if (contained.length) return contained.sort((a, b) => b.name.length - a.name.length)[0].name;
  const prefix = columns.find((c) => norm(c.name).startsWith(p) || p.startsWith(norm(c.name)));
  return prefix ? prefix.name : null;
}

const typeOf = (columns, name) => columns.find((c) => c.name === name)?.type;
const splitValues = (s) => s.split(/\s*(?:,|\bor\b|\band\b|\|)\s*/).map((v) => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean);

function matchValues(list, known) {
  if (!known) return list;
  return list.map((v) => known.find((k) => norm(k) === norm(v))).filter(Boolean);
}

/** Validate/normalise a spec against the working-table columns; returns {spec, warnings}. */
export function validateSpec(spec, columns, values = {}, fallback = null) {
  const warnings = [];
  const s = { sectionId: spec.sectionId, mark: MARKS.includes(spec.mark) ? spec.mark : 'bar', x: spec.x, y: spec.y ?? null, agg: AGGS.includes(spec.agg) ? spec.agg : 'sum', color: spec.color || null, sort: ['asc', 'desc', 'none'].includes(spec.sort) ? spec.sort : 'none', limit: Number.isInteger(spec.limit) && spec.limit > 0 ? spec.limit : null, filter: spec.filter || null, highlight: Array.isArray(spec.highlight) ? spec.highlight : [] };
  const has = (f) => columns.some((c) => c.name === f);
  if (!has(s.x)) {
    warnings.push(`x field "${s.x}" is not in the data`);
    if (fallback) return { spec: { ...fallback, sectionId: s.sectionId }, warnings: [...warnings, 'used the section plan default chart'] };
    s.x = columns.find((c) => c.type !== 'numeric')?.name || columns[0].name;
  }
  if (s.agg !== 'count' && (!has(s.y) || typeOf(columns, s.y) !== 'numeric')) {
    if (s.y) warnings.push(`y field "${s.y}" is not a numeric column`);
    const num = columns.find((c) => c.type === 'numeric' && c.name !== s.x);
    if (num) s.y = num.name; else { s.agg = 'count'; s.y = null; }
  }
  if (s.agg === 'count') s.y = null;
  if (s.mark === 'scatter' && typeOf(columns, s.x) !== 'numeric') { warnings.push('scatter needs a numeric x; switched to bar'); s.mark = 'bar'; }
  if ((s.mark === 'line' || s.mark === 'area') && typeOf(columns, s.x) === 'numeric') { warnings.push('line over numeric x replaced by scatter'); s.mark = 'scatter'; }
  if (s.color && (!has(s.color) || s.color === s.x || typeOf(columns, s.color) === 'numeric')) { warnings.push(`color field "${s.color}" dropped`); s.color = null; }
  if (s.mark === 'pie') s.color = null;
  if (s.filter) {
    if (!has(s.filter.field) || !Array.isArray(s.filter.values) || !s.filter.values.length) { warnings.push('filter dropped'); s.filter = null; } else {
      s.filter = { field: s.filter.field, values: matchValues(s.filter.values, values[s.filter.field]) };
      if (!s.filter.values.length) { warnings.push('filter values not found in data; filter dropped'); s.filter = null; }
    }
  }
  s.highlight = matchValues(s.highlight, values[s.x]);
  return { spec: s, warnings };
}

/** Canonical phrasing of a spec (the language model_3 is asked to write for r19). */
export function describeSpec(s) {
  let t = s.mark === 'scatter' ? `scatter chart of ${s.y} against ${s.x}` : `${s.mark} chart of ${s.agg === 'count' ? 'count' : `${s.agg} ${s.y}`} by ${s.x}`;
  if (s.color) t += ` colored by ${s.color}`;
  if (s.filter) t += ` where ${s.filter.field} is ${s.filter.values.join(' or ')}`;
  if (s.sort && s.sort !== 'none') t += ` sorted ${s.sort === 'asc' ? 'ascending' : 'descending'}`;
  if (s.limit) t += ` top ${s.limit}`;
  if (s.highlight?.length) t += ` highlighting ${s.highlight.join(' and ')}`;
  return t;
}

const STOP = '(?=$|[,;.]|\\s+colou?red\\b|\\s+where\\b|\\s+sorted\\b|\\s+top\\b|\\s+highlighting\\b)';

/** tool_5 extract (P2): parse a chart description sentence r19 into a spec r20. */
export function parseChartDescription(text, sectionId, columns, values = {}, fallback = null) {
  const t = String(text || '').trim();
  const lower = t.toLowerCase();
  const mark = (lower.match(/\b(bar|line|area|scatter|pie|donut)\b/) || [])[1];
  const spec = { sectionId, mark: mark === 'donut' ? 'pie' : mark || 'bar' };
  const main = t.match(new RegExp(`\\bof\\s+(.+?)\\s+(?:by|against|over|across|per|vs\\.?)\\s+(.+?)${STOP}`, 'i'));
  if (main) {
    const yPart = main[1].toLowerCase();
    const aggWord = (yPart.match(/\b(sum|total|average|mean|avg|count|number|min|minimum|max|maximum|median)\b/) || [])[1];
    spec.agg = { total: 'sum', average: 'mean', avg: 'mean', median: 'mean', number: 'count', minimum: 'min', maximum: 'max' }[aggWord] || aggWord || 'sum';
    spec.y = resolveField(yPart.replace(/\b(sum|total|average|mean|avg|count|number|min|minimum|max|maximum|median)\b( of)?/g, ''), columns);
    spec.x = resolveField(main[2], columns);
    if (spec.agg === 'count' && spec.y) spec.agg = 'sum';
  }
  const color = t.match(new RegExp(`colou?red by\\s+(.+?)${STOP}`, 'i'));
  if (color) spec.color = resolveField(color[1], columns);
  const where = t.match(new RegExp(`\\bwhere\\s+(.+?)\\s+(?:is|=|in|equals)\\s+(.+?)${STOP}`, 'i'));
  if (where) { const f = resolveField(where[1], columns); if (f) spec.filter = { field: f, values: splitValues(where[2]) }; }
  const sort = lower.match(/sorted\s+(asc|desc)/);
  if (sort) spec.sort = sort[1];
  const top = lower.match(/\btop\s+(\d+)/);
  if (top) spec.limit = Number(top[1]);
  const hl = t.match(/highlighting\s+(.+?)(?=$|[;.]|\s+sorted\b|\s+top\b|\s+where\b)/i);
  if (hl) spec.highlight = splitValues(hl[1]);
  return validateSpec(spec, columns, values, fallback);
}

/** tool_5 extract (P5): derive a chart spec from an edited narrative, keeping the previous spec where the text is silent. */
export function specFromNarrative(text, prev, columns, values = {}) {
  const lower = ` ${norm(text)} `;
  const reasons = [];
  const mentionPos = (c) => { const m = lower.match(new RegExp(`\\b${escapeRe(norm(c.name))}s?\\b`)); return m ? m.index : -1; };
  const mentioned = columns.map((c) => ({ ...c, pos: mentionPos(c) })).filter((c) => c.pos >= 0).sort((a, b) => a.pos - b.pos);
  // category values mentioned, per column
  const valueHits = {};
  for (const c of columns) {
    if (c.type === 'numeric') continue;
    const hits = (values[c.name] || []).filter((v) => new RegExp(`\\b${escapeRe(norm(v))}\\b`).test(lower));
    if (hits.length && hits.length < (values[c.name] || []).length) valueHits[c.name] = hits;
  }
  const s = { ...prev, highlight: [], filter: null };
  const num = mentioned.find((c) => c.type === 'numeric');
  if (num && num.name !== prev.y) { s.y = num.name; reasons.push(`y → ${num.name} (mentioned in text)`); }
  const temporal = columns.find((c) => c.type === 'temporal');
  const trendy = /\b(over time|trend|monthly|month|months|season|seasonal|summer|winter|rose|rise|rising|fell|fall|falling|grew|growth|increase|increased|decline|declined|peak|peaked)\b/.test(lower);
  if (trendy && temporal) {
    if (s.x !== temporal.name) reasons.push(`x → ${temporal.name} (text describes change over time)`);
    s.x = temporal.name;
    if (!['line', 'area'].includes(s.mark)) { s.mark = 'line'; reasons.push('mark → line'); }
  } else {
    const cat = mentioned.find((c) => c.type === 'categorical');
    const catByValue = Object.keys(valueHits).find((k) => typeOf(columns, k) === 'categorical');
    const nx = cat?.name || catByValue;
    if (nx && nx !== s.x) { s.x = nx; reasons.push(`x → ${nx} (mentioned in text)`); }
    if (typeOf(columns, s.x) !== 'temporal' && ['line', 'area'].includes(s.mark)) { s.mark = 'bar'; reasons.push('mark → bar (categorical x)'); }
  }
  if (/\b(share|proportion|percent|percentage|split|composition)\b/.test(lower) && typeOf(columns, s.x) === 'categorical' && (values[s.x] || []).length <= 8) { s.mark = 'pie'; reasons.push('mark → pie (text talks about shares)'); }
  if (/\b(highest|lowest|ranking|ranked|largest|smallest|most|least)\b/.test(lower) && s.mark === 'bar') { s.sort = 'desc'; reasons.push('sorted descending (text ranks items)'); }
  if (/\b(average|mean|typical)\b/.test(lower) && s.agg !== 'mean') { s.agg = 'mean'; reasons.push('aggregate → mean'); } else if (/\b(total|overall|combined|in all)\b/.test(lower) && s.agg !== 'sum') { s.agg = 'sum'; reasons.push('aggregate → sum'); } else if (/\b(number of|count of|how many)\b/.test(lower) && !num) { s.agg = 'count'; reasons.push('aggregate → count'); }
  const top = lower.match(/\btop\s+(\d+|three|five|ten)\b/);
  if (top) { s.limit = { three: 3, five: 5, ten: 10 }[top[1]] || Number(top[1]); s.sort = 'desc'; reasons.push(`top ${s.limit}`); }
  if (valueHits[s.x]) { s.highlight = valueHits[s.x]; reasons.push(`highlight ${valueHits[s.x].join(', ')}`); }
  const other = Object.keys(valueHits).find((k) => k !== s.x);
  if (other) {
    if (s.mark !== 'pie' && valueHits[other].length > 1) { s.color = other; reasons.push(`color by ${other}`); }
    s.filter = { field: other, values: valueHits[other] };
    reasons.push(`filter ${other} = ${valueHits[other].join(', ')}`);
  } else if (s.color && !mentioned.some((c) => c.name === s.color)) { s.color = null; reasons.push('color removed (not mentioned)'); }
  const { spec, warnings } = validateSpec(s, columns, values);
  return { spec, reasons: reasons.length ? reasons : ['text does not change the chart; previous spec kept'], warnings };
}

/** P6: apply a chart edit; returns the new spec version (r20_2) and the edit command record (r35). */
export function applyChartEdit(prev, changes, columns, values) {
  const allowed = ['mark', 'x', 'y', 'agg', 'color', 'sort', 'limit', 'filter', 'highlight'];
  const clean = Object.fromEntries(Object.entries(changes || {}).filter(([k]) => allowed.includes(k)));
  const r35 = { sectionId: prev.sectionId, changes: clean, issuedAt: new Date().toISOString() };
  const { spec, warnings } = validateSpec({ ...prev, ...clean }, columns, values);
  return { spec, r35: { ...r35, warnings } };
}
