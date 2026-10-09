import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../shared/tools.js';

const doc = 'The cat sat on the mat. It was happy.';
const span = { start: 4, end: 7, text: 'cat' };

test('P2 composeLocalizedPrompt marks the span and includes the instruction', () => {
  const p = t.composeLocalizedPrompt(doc, span, 'make it a dog');
  assert.match(p, /The ⟦cat⟧ sat/);
  assert.match(p, /make it a dog/);
});

test('P2 spliceReplacement replaces only the span', () => {
  assert.equal(t.spliceReplacement(doc, span, 'dog'), 'The dog sat on the mat. It was happy.');
});

test('span validation rejects stale spans', () => {
  assert.throws(() => t.spliceReplacement(doc, { start: 0, end: 3, text: 'xyz' }, 'a'), /no longer matches/);
});

test('P3 composeReferentialPrompt numbers referents', () => {
  const p = t.composeReferentialPrompt(doc, 'swap @1 and @2', [span, { start: 19, end: 22, text: 'mat' }]);
  assert.match(p, /@1 .*"""cat"""/);
  assert.match(p, /@2 .*"""mat"""/);
  assert.throws(() => t.composeReferentialPrompt(doc, 'x', []), /at least one/);
});

test('P5 tidy steps', () => {
  const t5 = t.normalizeWhitespace('a  b  \r\n\n\n\nc');
  assert.equal(t5, 'a b\n\nc\n');
  assert.equal(t.smartTypography(`He said "hi" -- it's 3-4... ok`), 'He said “hi” — it’s 3–4… ok');
});

test('P7/P8 compose prompts require selections', () => {
  assert.throws(() => t.composeImageEditPrompt('<svg/>', [], 'x'), /shape/);
  assert.throws(() => t.composeDrawPrompt('<svg/>', 'x', []), /location/);
  const p = t.composeDrawPrompt('<svg/>', 'a tree', [{ x: 10.04, y: 20 }]);
  assert.match(p, /\(x=10, y=20\)/);
});

test('P9 toCommand derives a label', () => {
  assert.deepEqual(t.toCommand('Draw a small pine tree with snow'), { label: 'small pine tree…', text: 'Draw a small pine tree with snow' });
});

test('output validation', () => {
  assert.equal(t.stripFences('```\nhello\n```'), 'hello');
  assert.equal(t.extractSvg('Here:\n<svg x="1"><rect/></svg>\nthanks'), '<svg x="1"><rect/></svg>');
  assert.throws(() => t.extractSvg('no svg'), /svg/);
});
