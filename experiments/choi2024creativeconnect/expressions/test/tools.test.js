import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
const { tool2ExtractArrangement, tool3ExpandLayouts, tool3SelectAlternates, tool4Compose, sanitizeSvg, normBox } = await import('../server/tools.js');
const { extractJson } = await import('../server/llm.js');
const { cleanKeyword } = await import('../server/pipeline.js');

test('normBox clamps into the unit square', () => {
  const b = normBox({ x: -1, y: 0.9, w: 3, h: 0.5 });
  assert.equal(b.x, 0);
  assert.ok(b.y + b.h <= 1.0001 && b.x + b.w <= 1.0001);
});

test('tool_2 extract: arrangement drops labels and sorts by area', () => {
  const a = tool2ExtractArrangement([{ label: 'cat', x: 0, y: 0, w: 0.1, h: 0.1 }, { label: 'sofa', x: 0.2, y: 0.2, w: 0.6, h: 0.5 }]);
  assert.equal(a.boxes.length, 2);
  assert.equal(a.boxes[0].w, 0.6);
  assert.equal(a.boxes[0].label, undefined);
});

test('tool_3 expand / select: four variants, alternates exclude the used one', () => {
  const v = tool3ExpandLayouts({ boxes: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.3 }] });
  assert.equal(v.length, 4);
  assert.equal(v[1].boxes[0].x, 0.6); // mirrored
  assert.deepEqual(tool3SelectAlternates(v, 'original').map((x) => x.id), ['mirrored', 'tightened', 'shifted']);
});

test('tool_4 compose keeps positions and adds new cards', () => {
  const b1 = tool4Compose({ version: 0, items: [] }, [{ text: 'cat', source: 'reference' }]);
  b1.items[0].x = 400;
  const b2 = tool4Compose(b1, [{ text: 'cat' }, { text: 'neon', source: 'manual' }]);
  assert.equal(b2.version, 2);
  assert.equal(b2.items.length, 2);
  assert.equal(b2.items[0].x, 400);
  const b3 = tool4Compose(b2, [{ text: 'neon' }]);
  assert.deepEqual(b3.items.map((i) => i.keyword), ['neon']);
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('here: <svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" href="http://e"/></svg> done');
  assert.ok(s.startsWith('<svg xmlns='));
  assert.ok(!/script|onclick|http:\/\/e/.test(s));
  assert.throws(() => sanitizeSvg('no svg'));
});

test('extractJson handles fences and prose', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":[1]}\n```'), { a: [1] });
  assert.deepEqual(extractJson('["x","y"]'), ['x', 'y']);
});

test('cleanKeyword enforces 1-3 words', () => {
  assert.equal(cleanKeyword('  Paper Cut-Out! '), 'paper cut-out');
  assert.equal(cleanKeyword('a b c d'), null);
  assert.equal(cleanKeyword(''), null);
});
