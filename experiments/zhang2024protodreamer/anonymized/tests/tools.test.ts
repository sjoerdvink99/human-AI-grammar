import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPrompts, composePrompt } from '../shared/promptTools.ts';
import { renderLayout } from '../shared/renderLayout.ts';
import { extractSvg } from '../server/svg.ts';
import type { Layout } from '../shared/types.ts';

const layout: Layout = {
  width: 640, height: 480,
  objects: [
    { id: 'a', kind: 'tree', label: 'tree', x: 20, y: 300, w: 90, h: 160, color: '#3f8f4f' },
    { id: 'b', kind: 'house', label: 'house', x: 400, y: 280, w: 160, h: 140, color: '#c9775a' },
  ],
};

test('tool_1 renderLayout draws every object', () => {
  const svg = renderLayout(layout);
  assert.match(svg, /^<svg/);
  assert.equal((svg.match(/<text/g) ?? []).length, 2);
});

test('tool_3 extract gives one prompt and region per object', () => {
  const ex = extractPrompts(layout, 'um a quiet autumn evening, a tall oak tree with orange leaves and a cosy house with lit windows', 'watercolor');
  assert.equal(ex.objectPrompts.length, 2);
  assert.equal(ex.regions.length, 2);
  assert.match(ex.objectPrompts[0].text, /oak tree/);
  assert.match(ex.objectPrompts[1].text, /lit windows/);
  assert.match(ex.globalPrompt, /autumn evening/);
  assert.match(ex.globalPrompt, /watercolor/);
  assert.doesNotMatch(ex.globalPrompt, /\bum\b/);
});

test('tool_3 compose is deterministic and has numeric params', () => {
  const ex = extractPrompts(layout, 'a sunny day', 'flat vector');
  const a = composePrompt(layout, ex, 'flat vector');
  const b = composePrompt(layout, ex, 'flat vector');
  assert.deepEqual(a, b);
  assert.equal(a.params.width, 640);
  assert.ok(a.params.layoutAdherence > 0 && a.params.layoutAdherence <= 1);
  assert.match(a.finalPrompt, /box x=20 y=300/);
});

test('extractSvg strips scripts and handlers and normalises size', () => {
  const raw = 'Here:\n```svg\n<svg width="10" onload="x()"><script>alert(1)</script><rect width="5" height="5" onclick="y()"/><circle r="40"/><circle r="30"/></svg>\n```';
  const svg = extractSvg(raw, 640, 480);
  assert.doesNotMatch(svg, /script|onload|onclick/);
  assert.match(svg, /viewBox="0 0 640 480"/);
  assert.match(svg, /width="640"/);
  assert.throws(() => extractSvg('no image here', 640, 480));
});
