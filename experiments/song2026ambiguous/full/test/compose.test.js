import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateComposite, sanitizeSvg } from '../server/compose.js';
import { extractJson } from '../server/model.js';

const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="img:0"/><image xlink:href="img:1"/><rect fill="url(#g)"/></svg>';

test('accepts a composite that uses every image', () => {
  const r = validateComposite({ title: 't', description: 'd', story_prompts: ['a'], svg: ok }, 2);
  assert.match(r.svg, /href="img:1"/);
  assert.deepEqual(r.storyPrompts, ['a']);
});

test('rejects a composite that leaves an image out', () => {
  assert.throws(() => validateComposite({ svg: ok }, 3), /img:2 is missing/);
});

test('rejects non-svg output', () => {
  assert.throws(() => validateComposite({ svg: '<div/>' }, 1), /single <svg>/);
});

test('sanitises scripts, handlers and external refs', () => {
  const s = sanitizeSvg('<svg><script>alert(1)</script><rect onclick="x()" fill="url(http://e.com/a)"/><image href="http://e.com/x.png"/><use href="#a"/></svg>');
  assert.doesNotMatch(s, /script|onclick|e\.com/);
  assert.match(s, /href="#a"/);
});

test('extracts JSON from fenced model output', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
});
