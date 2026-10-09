import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tool1Execute, listDatasets } from '../lib/data.js';
import { tool3ExtractAssetMeta, tool4MatchAssets } from '../lib/assets.js';
import { tool4SelectTemplate } from '../lib/templates.js';
import { parseChartDescription, specFromNarrative, applyChartEdit, describeSpec } from '../lib/chartspec.js';
import { executeSpec, renderChart } from '../lib/charts.js';
import { tool2Decompose, tool4ExtractWorkingData, tool4ComposePlan, valuesOf } from '../lib/pipeline.js';
import { composeReport } from '../lib/report.js';
import { renderOverview, columnDetail } from '../lib/overview.js';
import { process4Layout, process6Chart } from '../lib/edits.js';

const ds = tool1Execute('coffee-sales');
const r7 = {
  title: 'Online vs store', focus: 'growth of online', audience: 'managers',
  filters: [{ column: 'region', values: ['North', 'East'] }],
  subquestions: [
    { question: 'How did revenue develop by channel?', columns: ['month', 'channel', 'revenue'], analysis: 'trend' },
    { question: 'Which product sells most units?', columns: ['product', 'units'], analysis: 'ranking' },
  ],
};

test('P1 tool_1 execute loads all four representations', () => {
  assert.ok(listDatasets().length >= 3);
  assert.equal(ds.r2.rows.length, 768);
  assert.deepEqual(ds.r2.columns.map((c) => c.type), ['temporal', 'categorical', 'categorical', 'categorical', 'numeric', 'numeric']);
  assert.equal(ds.r3.rows.length, 6);
  assert.equal(ds.r4.rowCount, 768);
  assert.ok(ds.r5.length >= 3);
  assert.throws(() => tool1Execute('nope'));
});

test('P2 tool steps produce a composable plan', () => {
  const r8 = tool2Decompose(r7, ds.r3);
  assert.equal(r8[0].dimension, 'month');
  assert.equal(r8[0].breakdown, 'channel');
  const { r11, r12 } = tool4ExtractWorkingData({ r2: ds.r2, r3: ds.r3, r7, r8 });
  assert.ok(r11.rows.every((r) => ['North', 'East'].includes(r.region)));
  assert.ok(r12.rows.some((p) => p.column === 'revenue'));
  const r13 = tool3ExtractAssetMeta(ds.r5);
  assert.ok(r13.every((m) => m.tags.length));
  const r14 = tool4MatchAssets(ds.r5, r13, r12, r7);
  assert.ok(r14.length > 0 && r14.length <= 3);
  const r15 = tool4SelectTemplate('dashboard', 'casual');
  assert.equal(r15.textWidth, 'half');
  const { r16, r17 } = tool4ComposePlan({ r7, r11, r12, r15, r3: ds.r3 });
  assert.equal(r16[0].defaultSpec.mark, 'line');
  assert.equal(r16[1].defaultSpec.sort, 'desc');
  assert.ok(r17[0].rows.length > 0 && r17[0].columns.includes('sum_revenue'));
});

test('tool_5 extract parses the constrained chart phrasing', () => {
  const values = valuesOf(ds.r2);
  const { spec, warnings } = parseChartDescription('line chart of sum revenue by month colored by channel where region is North or East highlighting 2025-07', 's1', ds.r2.columns, values);
  assert.deepEqual([spec.mark, spec.agg, spec.y, spec.x, spec.color], ['line', 'sum', 'revenue', 'month', 'channel']);
  assert.deepEqual(spec.filter, { field: 'region', values: ['North', 'East'] });
  assert.deepEqual(spec.highlight, ['2025-07']);
  assert.equal(warnings.length, 0);
  const r = parseChartDescription('bar chart of mean units by product sorted descending top 2', 's2', ds.r2.columns, values);
  assert.equal(r.spec.limit, 2);
  assert.equal(r.spec.sort, 'desc');
  const bad = parseChartDescription('a nice chart', 's3', ds.r2.columns, values, { sectionId: 's3', mark: 'bar', x: 'region', y: 'units', agg: 'sum', sort: 'none', highlight: [] });
  assert.equal(bad.spec.x, 'region');
  assert.ok(bad.warnings.length);
  assert.match(describeSpec(spec), /^line chart of sum revenue by month/);
});

test('tool_5 extract derives a chart from an edited narrative (P5)', () => {
  const values = valuesOf(ds.r2);
  const prev = { sectionId: 's1', mark: 'bar', x: 'region', y: 'units', agg: 'sum', color: null, sort: 'none', limit: null, filter: null, highlight: [] };
  const a = specFromNarrative('Cold Brew and Latte revenue rose sharply every summer.', prev, ds.r2.columns, values);
  assert.equal(a.spec.x, 'month');
  assert.equal(a.spec.mark, 'line');
  assert.equal(a.spec.y, 'revenue');
  assert.equal(a.spec.color, 'product');
  assert.deepEqual(a.spec.filter.values.sort(), ['Cold Brew', 'Latte']);
  const b = specFromNarrative('The East region has the highest average units.', prev, ds.r2.columns, values);
  assert.equal(b.spec.x, 'region');
  assert.equal(b.spec.agg, 'mean');
  assert.equal(b.spec.sort, 'desc');
  assert.deepEqual(b.spec.highlight, ['East']);
});

test('tool_5 execute + translate', () => {
  const spec = { sectionId: 's', mark: 'bar', x: 'region', y: 'revenue', agg: 'sum', color: null, sort: 'desc', limit: 2, filter: null, highlight: ['East'] };
  const t = executeSpec(spec, ds.r2);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0].region, 'East');
  for (const mark of ['bar', 'line', 'area', 'pie']) assert.match(renderChart({ ...spec, mark }, t), /^<svg/);
  const sc = { ...spec, mark: 'scatter', x: 'units', y: 'revenue', color: 'product' };
  assert.match(renderChart(sc, executeSpec(sc, ds.r2)), /<circle/);
});

test('compose, overview, layout edit and chart edit', () => {
  const template = tool4SelectTemplate('article', 'neutral');
  const spec = { sectionId: 's1', mark: 'bar', x: 'region', y: 'revenue', agg: 'sum', color: null, sort: 'none', limit: null, filter: null, highlight: [] };
  const data = executeSpec(spec, ds.r2);
  const content = { title: 'T', lede: 'L', datasetTitle: ds.r4.title, images: [], sections: [{ id: 's1', heading: 'H', narrative: 'Revenue by region.', spec, chartData: data, chartSvg: renderChart(spec, data), caption: 'C' }] };
  const { report, layout } = composeReport(content, null, template, 'r24');
  assert.match(report.html, /data-section="s1"/);
  assert.equal(layout.length, 3);
  const r26 = renderOverview(ds.r3, report);
  assert.match(r26, /data-column="revenue"/);
  const r28 = columnDetail('revenue', ds.r3, report);
  assert.deepEqual(r28.usedIn[0].chartRoles, ['y value']);
  const current = { report, layout };
  const moved = process4Layout(current, layout.map((b, i) => ({ ...b, order: layout.length - i, width: 'half' })), 'r29');
  assert.equal(moved.layout.find((b) => b.blockId === 'header').width, 'half');
  const edited = process6Chart(current, ds.r2, 's1', { mark: 'pie', x: 'product' }, 'r38');
  assert.equal(edited.r20_2.mark, 'pie');
  assert.deepEqual(edited.r35.changes, { mark: 'pie', x: 'product' });
  const { spec: same } = applyChartEdit(spec, { bogus: 1 }, ds.r2.columns, valuesOf(ds.r2));
  assert.equal(same.mark, 'bar');
});
