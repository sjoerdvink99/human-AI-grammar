import test from 'node:test';
import assert from 'node:assert/strict';
import { tool2ExtractLayout, tool4Compose, tool3ExpandRegion, tool3SelectLayouts } from '../public/js/tools.js';
import { sanitizeSvg } from '../server/tools.js';
import { extractJson } from '../server/llm.js';

test('tool_2 extract keeps largest box per keyword, deduplicated', () => {
  const r6 = tool2ExtractLayout([
    { keyword: 'Cat', boxes: [{ x: 0, y: 0, w: 0.1, h: 0.1 }, { x: 0.5, y: 0.5, w: 0.4, h: 0.4 }] },
    { keyword: 'cat', boxes: [{ x: 0, y: 0, w: 0.2, h: 0.2 }] },
    { keyword: 'warm tones', boxes: [] },
  ]);
  assert.equal(r6.items.length, 1);
  assert.deepEqual(r6.items[0].box, { x: 0.5, y: 0.5, w: 0.4, h: 0.4 });
});

test('tool_4 compose keeps user placement, uses reference boxes, removes deselected', () => {
  const ref = { items: [{ keyword: 'tree', box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }] };
  const a = tool4Compose({ selected: ['tree', 'moon'], referenceLayout: ref, layout: null });
  assert.equal(a.items.length, 2);
  assert.deepEqual(a.items[0].box, ref.items[0].box);
  a.items[1].box = { x: 0.7, y: 0.7, w: 0.2, h: 0.2 };
  const b = tool4Compose({ selected: ['moon', 'lake'], referenceLayout: ref, layout: a });
  assert.deepEqual(b.items.map((i) => i.keyword), ['moon', 'lake']);
  assert.deepEqual(b.items[0].box, { x: 0.7, y: 0.7, w: 0.2, h: 0.2 });
  assert.equal(b.version, a.version + 1);
});

test('tool_3 expand produces slots inside the region; select excludes the used layout', () => {
  const region = { x: 0.2, y: 0.2, w: 0.5, h: 0.4 };
  const c = tool3ExpandRegion(region, 3);
  assert.ok(c.length >= 5);
  for (const cand of c) {
    assert.equal(cand.slots.length, 3);
    for (const s of cand.slots) {
      assert.ok(s.x >= 0.2 - 1e-9 && s.x + s.w <= 0.7 + 0.05 && s.y >= 0.2 - 1e-9 && s.y + s.h <= 0.6 + 0.05, `${cand.id} slot out of region`);
    }
  }
  const alt = tool3SelectLayouts(c, 'grid', 3);
  assert.equal(alt.length, 3);
  assert.ok(!alt.some((x) => x.id === 'grid'));
});

test('svg validation strips scripts and handlers', () => {
  const s = sanitizeSvg('here: <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><a href="http://x">a</a></svg> done');
  assert.ok(!/script|onload|http:/.test(s.replace('http://www.w3.org/2000/svg', '')));
  assert.throws(() => sanitizeSvg('no svg'));
});

test('extractJson handles fences and prose', () => {
  assert.deepEqual(extractJson('Sure:\n```json\n["a","b"]\n```'), ['a', 'b']);
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
});
