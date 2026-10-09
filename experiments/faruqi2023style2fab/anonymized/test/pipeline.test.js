import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLayout, extractThreshold, decomposeZones, matchZones, assignLabels, renderLayoutSvg, rectGap,
} from '../src/tools.js';
import { validateModifiedLayout, buildModifyPrompt } from '../src/modelOps.js';
import { parseJsonLoose } from '../src/model.js';
import { SAMPLES } from '../src/samples.js';
import { routes } from '../server.js';

test('tool_1 modify normalises units, synonyms and bounds', () => {
  const L = normalizeLayout({ width: 400, height: 300, unit: 'cm', objects: [{ id: 'a', kind: 'Couch', x: -20, y: 10, w: 200, h: 90 }] });
  assert.equal(L.unit, 'm');
  assert.equal(L.width, 4);
  assert.deepEqual(L.objects[0], { id: 'a', kind: 'sofa', x: 0, y: 0.1, w: 2, h: 0.9 });
  assert.throws(() => normalizeLayout({ width: 0, height: 1 }));
});

test('rectGap', () => {
  assert.equal(rectGap({ x: 0, y: 0, w: 1, h: 1 }, { x: 2, y: 0, w: 1, h: 1 }), 1);
  assert.equal(rectGap({ x: 0, y: 0, w: 1, h: 1 }, { x: 0.5, y: 0.5, w: 1, h: 1 }), 0);
});

for (const [key, raw] of Object.entries(SAMPLES)) {
  test(`process 1 tool chain on sample ${key}`, () => {
    const L = normalizeLayout(raw);
    const t = extractThreshold(L);
    assert.ok(t >= 0.2 && t <= 3);
    const zones = decomposeZones(L, t);
    assert.equal(zones.flatMap((z) => z.objectIds).length, L.objects.length);
    const matches = matchZones(L, zones);
    const labels = assignLabels(matches);
    assert.equal(Object.keys(labels).length, zones.length);
    assert.ok(Object.values(labels).includes('kitchen') || Object.values(labels).includes('bath'));
  });
}

test('process 2: a larger threshold yields fewer zones', () => {
  const L = normalizeLayout(SAMPLES.studio);
  const a = decomposeZones(L, 0.3).length, b = decomposeZones(L, 2.5).length;
  assert.ok(b < a);
});

test('model output validation clamps and drops bad objects', () => {
  const base = normalizeLayout(SAMPLES.flat);
  const { layout, warnings } = validateModifiedLayout({ objects: [
    { id: 'b1', kind: 'bed', x: 9.5, y: 0, w: 1.8, h: 2.1 },
    { id: 'x', kind: 'spaceship', x: 1, y: 1, w: 1, h: 1 },
  ] }, base);
  assert.equal(layout.objects.length, 1);
  assert.ok(layout.objects[0].x + layout.objects[0].w <= base.width);
  assert.ok(warnings.some((w) => w.includes('spaceship')));
  assert.throws(() => validateModifiedLayout({ foo: 1 }, base));
});

test('prompt contains layout, zones, labels and instruction only', () => {
  const L = normalizeLayout(SAMPLES.flat);
  const zones = decomposeZones(L, 0.5);
  const p = buildModifyPrompt(L, zones, assignLabels(matchZones(L, zones)), 'Add an armchair');
  assert.match(p, /<layout>/); assert.match(p, /Bath/); assert.match(p, /Add an armchair/);
});

test('parseJsonLoose handles fenced output', () => {
  assert.deepEqual(parseJsonLoose('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('tool_3 translate renders SVG', () => {
  const svg = renderLayoutSvg(normalizeLayout(SAMPLES.flat));
  assert.match(svg, /^<svg/); assert.match(svg, /shower/);
});

test('model modify route with mock provider', async () => {
  const L = normalizeLayout(SAMPLES.flat);
  const zones = decomposeZones(L, 0.5);
  const out = await routes['POST /api/modify']({ layout: L, zones, labels: {}, instruction: 'shift right' });
  assert.equal(out.layout.objects.length, L.objects.length);
});
