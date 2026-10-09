// Process 2 — question r6 -> planned, written, charted report r24 (+ layout r25*).
// Also the model_3 caption step reused by process 5.
import { callModel } from './model.js';
import { tool3ExtractAssetMeta, tool4MatchAssets } from './assets.js';
import { tool4SelectTemplate, GENRES, TONES } from './templates.js';
import { parseChartDescription, describeSpec, validateSpec } from './chartspec.js';
import { executeSpec, renderChart } from './charts.js';
import { composeReport } from './report.js';

export const ANALYSES = ['trend', 'comparison', 'ranking', 'composition', 'distribution', 'correlation'];

const compactProfile = (r3) => r3.rows.map((p) => ({ column: p.column, type: p.type, description: p.description, distinct: p.distinct, ...(p.type === 'numeric' ? { min: p.min, max: p.max, mean: p.mean } : { values: (p.top || []).map((t) => t.value).slice(0, 12) }) }));

export function valuesOf(table) {
  const out = {};
  for (const c of table.columns) if (c.type !== 'numeric') out[c.name] = [...new Set(table.rows.map((r) => String(r[c.name])))].sort();
  return out;
}

// ---------------------------------------------------------------- model_1 extract
const INTENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'focus', 'audience', 'filters', 'subquestions'],
  properties: {
    title: { type: 'string', description: 'Working title for the report' },
    focus: { type: 'string', description: 'One sentence: what the user wants to learn' },
    audience: { type: 'string' },
    filters: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['column', 'values'], properties: { column: { type: 'string' }, values: { type: 'array', items: { type: 'string' } } } } },
    subquestions: {
      type: 'array', minItems: 2, maxItems: 4,
      items: { type: 'object', additionalProperties: false, required: ['question', 'columns', 'analysis'], properties: { question: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } }, analysis: { type: 'string', enum: ANALYSES } } },
    },
  },
};

export async function model1ExtractIntent({ r3, r4, r6, r2 }) {
  const profile = r3.rows.map((p) => p.column);
  const values = valuesOf(r2);
  const validate = (out) => {
    const filters = (out.filters || []).filter((f) => profile.includes(f.column) && values[f.column])
      .map((f) => ({ column: f.column, values: f.values.filter((v) => values[f.column].includes(v)) }))
      .filter((f) => f.values.length);
    const subquestions = (out.subquestions || []).map((s) => ({ ...s, columns: s.columns.filter((c) => profile.includes(c)), analysis: ANALYSES.includes(s.analysis) ? s.analysis : 'comparison' })).filter((s) => s.columns.length);
    if (!subquestions.length) throw new Error(`no sub-question references real columns; valid columns are ${profile.join(', ')}`);
    return { ...out, filters, subquestions: subquestions.slice(0, 4) };
  };
  return callModel({
    role: 'model_1',
    system: 'You are the analysis planner of a data-report tool. You turn a user request about one dataset into a structured analysis intent. Use only column names and category values that exist in the dataset profile. Return only the JSON object.',
    prompt: `Dataset metadata:\n${JSON.stringify({ title: r4.title, description: r4.description, rows: r4.rowCount }, null, 1)}\n\nColumn profile:\n${JSON.stringify(compactProfile(r3), null, 1)}\n\nUser request:\n"""${r6}"""\n\nExtract the analysis intent: a report title, the focus, the intended audience (guess "general readers" if unstated), row filters the request implies (exact column names and exact values; empty list if none), and 2–4 sub-questions that together answer the request. Each sub-question lists the columns it needs (exact names, include the measure and the grouping column) and one analysis type: ${ANALYSES.join(', ')}.`,
    schema: INTENT_SCHEMA,
    validate,
  });
}

// ---------------------------------------------------------------- tool_2 decompose
const MEAN_LIKE = /avg|average|mean|share|rate|ratio|pct|percent|temperature|temp|pm25|pm10|no2|score|minutes|price/i;
export const defaultAgg = (col) => (MEAN_LIKE.test(col) ? 'mean' : 'sum');

/** Normalise one sub-question into an analysis task record (used by tool_2 and again by tool_4 compose). */
export function toTask(sq, i, r3) {
  const types = Object.fromEntries(r3.rows.map((p) => [p.column, p.type]));
  const cols = sq.columns.filter((c) => types[c]);
  const measures = cols.filter((c) => types[c] === 'numeric');
  const dims = cols.filter((c) => types[c] !== 'numeric');
  const temporal = r3.rows.find((p) => p.type === 'temporal')?.column;
  let dimension = dims[0];
  if (sq.analysis === 'trend' && temporal) dimension = temporal;
  if (!dimension && sq.analysis !== 'correlation') dimension = r3.rows.find((p) => p.type === 'categorical')?.column || temporal;
  const breakdown = dims.find((d) => d !== dimension) || null;
  return { taskId: `s${i + 1}`, question: sq.question, analysis: sq.analysis, columns: cols, dimension: dimension || null, breakdown, measures };
}

export function tool2Decompose(r7, r3) {
  return r7.subquestions.map((sq, i) => toTask(sq, i, r3));
}

// ---------------------------------------------------------------- model_2 assign
const LABEL_SCHEMA = { type: 'object', additionalProperties: false, required: ['genre', 'tone', 'rationale'], properties: { genre: { type: 'string', enum: GENRES }, tone: { type: 'string', enum: TONES }, rationale: { type: 'string' } } };

export async function model2AssignLabels({ r4, r7, r8 }) {
  const out = await callModel({
    role: 'model_2',
    system: 'You are the editor of a data-report tool. You decide the report genre and writing tone. Return only the JSON object.',
    prompt: `Dataset: ${r4.title}\nIntent: ${JSON.stringify({ title: r7.title, focus: r7.focus, audience: r7.audience })}\nAnalysis tasks: ${JSON.stringify(r8.map((t) => ({ question: t.question, analysis: t.analysis })))}\n\nAssign:\n- genre: "article" (narrative, read top to bottom), "dashboard" (side-by-side text and charts for monitoring/comparison), or "infographic" (visual-first, short text, for broad audiences)\n- tone: neutral, formal, casual or journalistic, fitting the audience\nGive a one-sentence rationale.`,
    schema: LABEL_SCHEMA,
    validate: (o) => { if (!GENRES.includes(o.genre) || !TONES.includes(o.tone)) throw new Error('genre/tone outside the allowed set'); return o; },
  });
  return { r9: out.genre, r10: out.tone, rationale: out.rationale };
}

// ---------------------------------------------------------------- tool_4 extract
export function tool4ExtractWorkingData({ r2, r3, r7, r8 }) {
  const keep = new Set();
  for (const t of r8) { t.columns.forEach((c) => keep.add(c)); if (t.dimension) keep.add(t.dimension); if (t.breakdown) keep.add(t.breakdown); }
  for (const f of r7.filters) keep.add(f.column);
  // keep every non-numeric column so narrative edits (P5) can refer to them
  r2.columns.filter((c) => c.type !== 'numeric').forEach((c) => keep.add(c.name));
  const columns = r2.columns.filter((c) => keep.has(c.name));
  const rows = r2.rows.filter((r) => r7.filters.every((f) => f.values.includes(String(r[f.column])))).map((r) => Object.fromEntries(columns.map((c) => [c.name, r[c.name]])));
  const r11 = { columns, rows, filters: r7.filters };
  const r12 = { columns: r3.columns, rows: r3.rows.filter((p) => keep.has(p.column)) };
  return { r11, r12 };
}

// ---------------------------------------------------------------- tool_4 compose
function defaultSpecFor(task, r11, values) {
  const m = task.measures[0];
  const base = { sectionId: task.taskId, x: task.dimension, y: m || null, agg: m ? defaultAgg(m) : 'count', sort: 'none' };
  const smallBreakdown = task.breakdown && (values[task.breakdown] || []).length <= 6;
  let spec;
  switch (task.analysis) {
    case 'trend': spec = { ...base, mark: 'line', color: smallBreakdown ? task.breakdown : null }; break;
    case 'ranking': spec = { ...base, mark: 'bar', sort: 'desc' }; break;
    case 'composition': spec = { ...base, mark: (values[task.dimension] || []).length <= 8 ? 'pie' : 'bar', sort: 'desc' }; break;
    case 'correlation': spec = task.measures.length >= 2 ? { ...base, mark: 'scatter', x: task.measures[0], y: task.measures[1], color: task.dimension } : { ...base, mark: 'bar' }; break;
    default: spec = { ...base, mark: 'bar', color: smallBreakdown && task.analysis === 'comparison' ? task.breakdown : null };
  }
  return validateSpec(spec, r11.columns, values).spec;
}

function summaryTable(task, r11) {
  const groupBy = [task.dimension, task.breakdown].filter(Boolean);
  const measures = task.measures.length ? task.measures : [];
  const groups = new Map();
  for (const r of r11.rows) {
    const k = JSON.stringify(groupBy.map((g) => r[g]));
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const cols = [...groupBy, 'rows', ...measures.map((m) => `${defaultAgg(m)}_${m}`)];
  let rows = [...groups.entries()].map(([k, rs]) => {
    const row = Object.fromEntries(groupBy.map((g, i) => [g, JSON.parse(k)[i]]));
    row.rows = rs.length;
    for (const m of measures) {
      const vals = rs.map((r) => Number(r[m])).filter((v) => !Number.isNaN(v));
      const s = vals.reduce((a, b) => a + b, 0);
      row[`${defaultAgg(m)}_${m}`] = Math.round((defaultAgg(m) === 'mean' ? s / (vals.length || 1) : s) * 100) / 100;
    }
    return row;
  });
  rows.sort((a, b) => groupBy.map((g) => (a[g] < b[g] ? -1 : a[g] > b[g] ? 1 : 0)).find((d) => d) || 0);
  if (rows.length > 60 && task.breakdown) { // too fine-grained: drop the breakdown
    return summaryTable({ ...task, breakdown: null }, r11);
  }
  rows = rows.slice(0, 60);
  return { sectionId: task.taskId, title: task.question, columns: cols, rows };
}

export function tool4ComposePlan({ r7, r11, r12, r15, r3 }) {
  const values = valuesOf(r11);
  const r8again = r7.subquestions.map((sq, i) => toTask(sq, i, r3));
  const fields = r11.columns.map((c) => ({ name: c.name, type: c.type, ...(values[c.name] ? { values: values[c.name].slice(0, 30) } : {}) }));
  const r16 = r8again.map((t, i) => {
    const spec = defaultSpecFor(t, r11, values);
    return { sectionId: t.taskId, order: i, question: t.question, analysis: t.analysis, dimension: t.dimension, breakdown: t.breakdown, measures: t.measures, defaultChart: describeSpec(spec), defaultSpec: spec, fields, genre: r15.genre, tone: r15.tone, reportTitle: r7.title, focus: r7.focus, audience: r7.audience, filters: r7.filters, profile: r12.rows.filter((p) => t.columns.includes(p.column)).map((p) => ({ column: p.column, description: p.description })) };
  });
  const r17 = r8again.map((t) => summaryTable(t, r11));
  return { r16, r17 };
}

// ---------------------------------------------------------------- model_3 generate (sections)
const SECTIONS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'lede', 'sections'],
  properties: {
    title: { type: 'string' }, lede: { type: 'string' },
    sections: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['sectionId', 'heading', 'narrative', 'chartDescription'], properties: { sectionId: { type: 'string' }, heading: { type: 'string' }, narrative: { type: 'string' }, chartDescription: { type: 'string' } } } },
  },
};

const GENRE_GUIDE = { article: '2 short paragraphs per section (90–150 words)', dashboard: '2–3 crisp sentences per section (40–70 words)', infographic: '1–2 punchy sentences per section (20–45 words)' };

export async function model3GenerateSections({ r16, r17, r14 }) {
  const ids = r16.map((s) => s.sectionId);
  const first = r16[0];
  const validate = (o) => {
    const got = new Map((o.sections || []).map((s) => [s.sectionId, s]));
    const missing = ids.filter((id) => !got.get(id)?.narrative?.trim());
    if (missing.length) throw new Error(`missing narrative for sections ${missing.join(', ')}`);
    return { title: o.title.trim() || first.reportTitle, lede: o.lede.trim(), sections: ids.map((id) => { const s = got.get(id); return { sectionId: id, heading: s.heading.trim(), narrative: s.narrative.trim().slice(0, 2000), chartDescription: s.chartDescription.trim() }; }) };
  };
  return callModel({
    role: 'model_3',
    system: `You are the writer of a data report. Write in a ${first.tone} tone for ${first.audience}. Only state numbers that appear in, or follow by simple arithmetic from, the summary tables you are given. Never invent data. Return only the JSON object.`,
    prompt: `Report working title: ${first.reportTitle}\nFocus: ${first.focus}\nGenre: ${first.genre} — write ${GENRE_GUIDE[first.genre]}.\n${first.filters.length ? `Data is filtered to: ${JSON.stringify(first.filters)}\n` : ''}Illustrations that will appear: ${r14.map((i) => i.title).join(', ') || 'none'}\n\nAvailable fields for charts: ${JSON.stringify(first.fields)}\n\nSections (plan + summary table each):\n${r16.map((s) => `--- ${s.sectionId}: ${s.question}\nanalysis: ${s.analysis}; suggested chart: ${s.defaultChart}\ncolumn notes: ${JSON.stringify(s.profile)}\nsummary table (${r17.find((t) => t.sectionId === s.sectionId).columns.join(', ')}):\n${JSON.stringify(r17.find((t) => t.sectionId === s.sectionId).rows)}`).join('\n\n')}\n\nWrite: a final report title, a one-sentence lede, and for every section (same sectionId) a heading, the narrative, and a chartDescription.\nThe chartDescription must be ONE line in exactly this phrasing (optional parts in brackets), using exact field names:\n  <bar|line|area|pie|scatter> chart of <sum|mean|count|min|max> <numeric field> by <field> [colored by <field>] [where <field> is <value> or <value>] [sorted descending|ascending] [top <n>] [highlighting <value> and <value>]\nFor scatter: "scatter chart of <numeric y> against <numeric x> [colored by <field>]". For count: "bar chart of count by <field>".\nUse "highlighting" for the categories (or months) your narrative emphasises. Start from the suggested chart and change it only if another chart supports your narrative better.`,
    schema: SECTIONS_SCHEMA,
    validate,
  });
}

// ---------------------------------------------------------------- model_3 generate (captions)
const CAPTIONS_SCHEMA = { type: 'object', additionalProperties: false, required: ['captions'], properties: { captions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['sectionId', 'caption'], properties: { sectionId: { type: 'string' }, caption: { type: 'string' } } } } } };

/** items: [{sectionId, narrative, spec, data}] (narrative r18, spec r20, chart data r21 which r22 draws). */
export async function model3GenerateCaptions(items, tone = 'neutral') {
  const ids = items.map((i) => i.sectionId);
  const out = await callModel({
    role: 'model_3',
    system: `You are the writer of a data report and write chart captions in a ${tone} tone. A caption says what the chart shows and its single most important takeaway, using only the chart data given. Max 30 words each. Return only the JSON object.`,
    prompt: items.map((i) => `--- ${i.sectionId}\nchart: ${describeSpec(i.spec)}\nchart data (${i.data.columns.join(', ')}): ${JSON.stringify(i.data.rows.slice(0, 150))}\nsection narrative: ${i.narrative}`).join('\n\n') + `\n\nWrite one caption for each sectionId: ${ids.join(', ')}.`,
    schema: CAPTIONS_SCHEMA,
    validate: (o) => {
      const m = new Map(o.captions.map((c) => [c.sectionId, c.caption.trim()]));
      const missing = ids.filter((id) => !m.get(id));
      if (missing.length) throw new Error(`missing captions for ${missing.join(', ')}`);
      return Object.fromEntries(ids.map((id) => [id, m.get(id).slice(0, 300)]));
    },
  });
  return out;
}

// ---------------------------------------------------------------- whole process 2
/**
 * Runs process 2. `emit(stepId, status, payload)` reports progress so the UI can show each step.
 * Returns all intermediate representations plus the composed report.
 */
export async function runProcess2({ r2, r3, r4, r5, r6 }, emit = () => {}) {
  const step = async (id, label, fn, summarize = (x) => x) => {
    emit(id, 'running', { label });
    const t0 = Date.now();
    const out = await fn();
    emit(id, 'done', { label, ms: Date.now() - t0, output: summarize(out) });
    return out;
  };
  if (!r6 || !r6.trim()) throw new Error('Please write a question first (r6).');
  const r7 = await step('model_1-extract', '[model_1 extract] intent r7', () => model1ExtractIntent({ r2, r3, r4, r6 }));
  const r8 = await step('tool_2-decompose', '[tool_2 decompose] tasks r8*', () => tool2Decompose(r7, r3));
  const { r9, r10, rationale } = await step('model_2-assign', '[model_2 assign] genre r9 + tone r10', () => model2AssignLabels({ r4, r7, r8 }));
  const { r11, r12 } = await step('tool_4-extract', '[tool_4 extract] working data r11 + r12', () => tool4ExtractWorkingData({ r2, r3, r7, r8 }), (o) => ({ r11: { columns: o.r11.columns, rowCount: o.r11.rows.length, filters: o.r11.filters }, r12: o.r12.rows.map((p) => p.column) }));
  const r13 = await step('tool_3-extract', '[tool_3 extract] illustration metadata r13*', () => tool3ExtractAssetMeta(r5));
  const r14 = await step('tool_4-match', '[tool_4 match] matched illustrations r14*', () => tool4MatchAssets(r5, r13, r12, r7), (o) => o.map(({ svg, ...m }) => m));
  const r15 = await step('tool_4-select', '[tool_4 select] template r15', () => tool4SelectTemplate(r9, r10));
  const { r16, r17 } = await step('tool_4-compose', '[tool_4 compose] section plan r16* + tables r17*', () => tool4ComposePlan({ r7, r11, r12, r15, r3 }), (o) => ({ r16: o.r16.map(({ fields, profile, ...s }) => s), r17: o.r17 }));
  const gen = await step('model_3-generate-sections', '[model_3 generate]~ narratives r18* + chart descriptions r19*', () => model3GenerateSections({ r16, r17, r14 }));
  const r18 = gen.sections.map((s) => ({ sectionId: s.sectionId, heading: s.heading, narrative: s.narrative }));
  const r19 = gen.sections.map((s) => ({ sectionId: s.sectionId, text: s.chartDescription }));
  const values = valuesOf(r11);
  const r20 = await step('tool_5-extract', '[tool_5 extract] chart specs r20*', () => r19.map((d) => {
    const fallback = r16.find((s) => s.sectionId === d.sectionId).defaultSpec;
    const { spec, warnings } = parseChartDescription(d.text, d.sectionId, r11.columns, values, fallback);
    return { ...spec, source: d.text, warnings };
  }));
  const r21 = await step('tool_5-execute', '[tool_5 execute] chart data r21*', () => r20.map((s) => ({ sectionId: s.sectionId, ...executeSpec(s, r11) })), (o) => o.map((t) => ({ sectionId: t.sectionId, columns: t.columns, rowCount: t.rows.length })));
  const r22 = await step('tool_5-translate', '[tool_5 translate] charts r22*', () => r20.map((s, i) => ({ sectionId: s.sectionId, svg: renderChart(s, r21[i], r15) })), (o) => o.map((c) => ({ sectionId: c.sectionId, bytes: c.svg.length })));
  const r23 = await step('model_3-generate-captions', '[model_3 generate]~ captions r23*', () => model3GenerateCaptions(r20.map((s, i) => ({ sectionId: s.sectionId, narrative: r18[i].narrative, spec: s, data: r21[i] })), r10));
  const content = {
    title: gen.title,
    lede: gen.lede,
    datasetTitle: r4.title,
    images: r14,
    sections: r18.map((n, i) => ({ id: n.sectionId, heading: n.heading, narrative: n.narrative, chartDescription: r19[i].text, spec: r20[i], chartData: r21[i], chartSvg: r22[i].svg, caption: r23[n.sectionId] })),
  };
  const { report: r24, layout: r25 } = await step('tool_5-compose', '[tool_5 compose] report r24 + layout r25*', () => composeReport(content, null, r15, 'r24'), (o) => ({ title: o.report.title, blocks: o.layout.length }));
  return { r6, r7, r8, r9, r10, labelRationale: rationale, r11, r12, r13, r14, r15, r16, r17, r18, r19, r20, r21, r22, r23, r24, r25 };
}
