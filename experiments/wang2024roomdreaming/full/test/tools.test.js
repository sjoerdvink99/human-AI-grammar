import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseJsonFromText, validateSegmentation, validateDepth, validateControls, validateDirections,
  expandPreferred, composeImagePrompts, sanitizeSvg, sampleWeighted, DEPTH_ROWS, DEPTH_COLS,
} from '../server/tools.js';

test('parseJsonFromText handles fences and prose', () => {
  assert.deepEqual(parseJsonFromText('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonFromText('x {"b":[2]} y'), { b: [2] });
  assert.throws(() => parseJsonFromText('nothing'));
});

test('validateSegmentation clamps, maps labels, drops degenerate polygons', () => {
  const s = validateSegmentation({ segments: [
    { label: 'Left Wall', polygon: [[0, 0], [0.5, 0], [0.5, 1.4]] },
    { label: 'floor', polygon: [[0, 0]] },
    { label: 'spaceship', polygon: [[0, 0], [1, 0], [1, 1]] },
  ] });
  assert.equal(s.segments.length, 2);
  assert.equal(s.segments[0].label, 'wall');
  assert.equal(s.segments[0].polygon[2][1], 1);
  assert.equal(s.segments[1].label, 'other');
  assert.throws(() => validateSegmentation({ segments: [] }));
});

test('validateDepth resamples to the fixed grid', () => {
  const d = validateDepth({ values: [[0, 1], [0.5, 2]] });
  assert.equal(d.values.length, DEPTH_ROWS);
  assert.equal(d.values[0].length, DEPTH_COLS);
  assert.equal(d.values[DEPTH_ROWS - 1][DEPTH_COLS - 1], 1);
});

test('validateControls and validateDirections', () => {
  assert.deepEqual(validateControls({ adherence: 2, newRatio: -1, batchSize: 30 }), { adherence: 1, newRatio: 0, batchSize: 8 });
  assert.deepEqual(validateDirections({ directions: ['A b', 'a B', ' c '] }, 3), ['A b', 'c']);
});

test('tool expand: likes and bookmarks add prompts, removal drops them', () => {
  const designs = [{ id: 'd1', prompt: 'p1', direction: 'dir1' }, { id: 'd2', prompt: 'p2', direction: 'dir2' }];
  let pp = expandPreferred([], { d1: { liked: true, bookmarked: false } }, designs);
  pp = expandPreferred(pp, { d2: { liked: true, bookmarked: true } }, designs);
  assert.deepEqual(pp.map((p) => [p.designId, p.weight, p.direction]), [['d1', 1, 'dir1'], ['d2', 3, 'dir2']]);
  pp = expandPreferred(pp, { d1: { liked: false, bookmarked: false } }, designs);
  assert.deepEqual(pp.map((p) => p.designId), ['d2']);
});

test('tool compose: ratio splits new directions and preferred variations', () => {
  const controls = { adherence: 0.7, newRatio: 0.5, batchSize: 4 };
  const preferredPrompts = [{ designId: 'x', prompt: 'old', direction: 'Japandi oak', weight: 1 }];
  const out = composeImagePrompts({ requirements: 'pet friendly', controls, preferredPrompts, newDirections: ['Boho rattan', 'Art deco brass'], rand: () => 0 });
  assert.equal(out.length, 4);
  assert.equal(out.filter((p) => p.source === 'new').length, 2);
  assert.equal(out.filter((p) => p.source === 'preferred').length, 2);
  assert.ok(out.every((p) => p.text.includes('pet friendly')));
  assert.ok(out.find((p) => p.source === 'preferred').text.startsWith('Japandi oak'));
  // With no preferences everything is new regardless of ratio.
  const first = composeImagePrompts({ requirements: '', controls: { ...controls, newRatio: 0 }, preferredPrompts: [], newDirections: ['a', 'b', 'c', 'd'] });
  assert.ok(first.every((p) => p.source === 'new'));
});

test('sampleWeighted returns n items', () => {
  assert.equal(sampleWeighted([{ weight: 1 }, { weight: 2 }], 5).length, 5);
  assert.equal(sampleWeighted([], 3).length, 0);
});

test('sanitizeSvg strips scripts and handlers, requires content', () => {
  const shapes = '<rect/>'.repeat(9);
  const svg = sanitizeSvg(`text <svg viewBox="0 0 10 10" onload="x()"><script>bad()</script><image href="http://evil"/>${shapes}</svg> more`);
  assert.ok(!svg.includes('script') && !svg.includes('onload') && !svg.includes('evil'));
  assert.throws(() => sanitizeSvg('<svg viewBox="0 0 1 1"><rect/></svg>'));
});
