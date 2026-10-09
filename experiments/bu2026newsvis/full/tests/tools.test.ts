import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VectorIndex } from '../server/vectorIndex.ts';
import { extractJson } from '../server/llm.ts';
import { parseCsv } from '../server/tableFilter.ts';
import { validateSpec, templateSpec } from '../server/chartSpec.ts';
import { estimateWordTimings } from '../server/tts.ts';
import { sanitizeSvg } from '../server/imageGen.ts';
import { applyChartSettings, renderChart } from '../web/src/lib/chart.ts';
import { extractSalientRegion, optimizeAnnotationLayout, selectNarrativeLayout } from '../web/src/lib/layout.ts';
import type { KnowledgeEntry } from '../shared/types.ts';

const knowledge: KnowledgeEntry[] = JSON.parse(fs.readFileSync('server/data/financialKnowledge.json', 'utf8'));
const table = parseCsv('year,revenue\n2022,9.6\n2023,10.5\n2024,12.4\n');

test('tool_1 match retrieves the relevant attribute definition', () => {
  const idx = new VectorIndex(knowledge);
  assert.equal(idx.search('Diluted earnings per share were $2.41, beating estimates', 1)[0].entry.attribute, 'eps');
  assert.equal(idx.search('The board approved a $2 billion share buyback program', 1)[0].entry.attribute, 'dividends');
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a": [1, "}"]}\n```'), { a: [1, '}'] });
});

test('parseCsv coerces numbers', () => {
  assert.deepEqual(table.columns, ['year', 'revenue']);
  assert.equal(table.rows[2].revenue, 12.4);
});

test('tool_3 evaluate flags unknown fields and accepts the template', () => {
  assert.equal(validateSpec(templateSpec(table, 'Revenue'), table).status, 'valid');
  const bad = { data: { name: 'table' }, mark: 'bar', encoding: { x: { field: 'nope', type: 'ordinal' } } };
  assert.equal(validateSpec(bad, table).status, 'invalid');
});

test('chart settings change the mark and add labels', () => {
  const s = applyChartSettings(templateSpec(table, 'R'), { chartType: 'line', color: '#ff0000', title: 'T', showLabels: true });
  assert.equal(s.layer[0].mark.type, 'line');
  assert.equal(s.layer[0].mark.color, '#ff0000');
  assert.equal(s.layer[1].mark.type, 'text');
});

test('tool_3 translate yields a scenegraph with bound data', async () => {
  // node has no canvas: render only the scenegraph via a stub of toCanvas
  const vega = await import('vega');
  const orig = vega.View.prototype.toCanvas;
  (vega.View.prototype as any).toCanvas = async () => ({ width: 100, height: 100 });
  try {
    const r = await renderChart(templateSpec(table, 'R'), table);
    assert.equal(r.scenegraph.length, 3);
    assert.equal(r.scenegraph[2].datum.year, 2024);
    assert.ok(r.scenegraph[2].bounds.y2 > r.scenegraph[2].bounds.y1);
  } finally {
    vega.View.prototype.toCanvas = orig;
  }
});

test('word timings span the audio duration in order', () => {
  const w = estimateWordTimings('Revenue rose 18% to $12.4 billion.', 3);
  assert.equal(w.length, 6);
  assert.ok(w.every((x, i) => i === 0 || x.start >= w[i - 1].end - 1e-9));
  assert.ok(w[w.length - 1].end <= 3);
});

test('sanitizeSvg strips scripts and external refs', () => {
  const s = sanitizeSvg('<svg><script>x</script><image href="http://e/x.png"/><rect onclick="x"/></svg>');
  assert.ok(!/script|http|onclick/.test(s));
});

test('tool_6 picks caption placement away from the salient region and avoids occluding marks', () => {
  const w = 40, h = 20, data = new Float32Array(w * h);
  for (let j = 12; j < 20; j++) for (let i = 0; i < w; i++) data[j * w + i] = 1; // salient bottom
  const m = { w, h, data };
  const region = extractSalientRegion(m);
  assert.ok(region.y > 0.5);
  assert.notEqual(selectNarrativeLayout(m, region, 16 / 9).caption, 'bottom-band');
  const boxes = optimizeAnnotationLayout(
    [{ planId: 'a', target: { x1: 600, y1: 300, x2: 650, y2: 600 }, size: { w: 200, h: 50 } }],
    [{ x1: 600, y1: 300, x2: 650, y2: 600 }, { x1: 660, y1: 200, x2: 710, y2: 600 }],
    { w: 2, h: 2, data: new Float32Array(4) },
    { w: 1280, h: 720 },
  );
  const b = boxes[0];
  assert.ok(b.x + b.w <= 1280 && b.y >= 0);
  assert.ok(b.y + b.h <= 300 || b.x >= 710 || b.x + b.w <= 600, 'box must not overlap marks');
});
