// Exercises every model operation end-to-end against the mock provider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.MOCK_MODEL = '1';
const ops = await import('../server/operations.js');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/></svg>';
const ratings = [{ facet: 'palette', value: 'white', importance: 5 }, { facet: 'mood', value: 'calm', importance: 2 }];

test('extract -> modify -> evaluate -> generate -> assign', async () => {
  const attrs = await ops.extractAttributes({ brief: 'b', sourceImage: svg });
  assert.ok(attrs.every(a => ops.FACETS.includes(a.facet)));
  const { svg: out } = await ops.modifyDesign({ brief: 'b', ratings, baseSvg: svg, region: { x: 1, y: 1, width: 10, height: 10 }, request: 'r' });
  assert.match(out, /<rect x="1"/);
  const checks = await ops.checkDesign({ brief: 'b', ratings, svg: out });
  assert.equal(checks.length, ratings.length);
  assert.ok(checks.every(c => ops.CHECK_VERDICTS.includes(c.verdict)));
  const sugg = await ops.suggestEdits({ brief: 'b', ratings, svg: out, checks });
  assert.ok(sugg.length >= 1);
  const labels = await ops.assignFit({ spec: { title: 't' }, library: [{ id: 'a', name: 'A', svg }, { id: 'b', name: 'B', svg: out }] });
  assert.deepEqual(labels.map(l => l.id), ['a', 'b']);
});
