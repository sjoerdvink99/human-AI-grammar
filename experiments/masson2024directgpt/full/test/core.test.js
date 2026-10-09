import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  History, composeLocalizedPrompt, cleanReplacement, spliceReplacement,
  composeReferentialPrompt, stripDelimiters, cleanDocument,
  ensureUniqueIds, sanitizeSvg, extractSvg, prepareSvg,
  composeImageEditPrompt, composeSvgPrompt, abstractCommand, fillCommand, stripFences,
} from '../public/lib/core.js';

test('History: undo/redo restore saved states without recomputing (process 5)', () => {
  const h = new History();
  h.push('a', 'one'); h.push('b', 'two'); h.push('c', 'three');
  assert.equal(h.undo(), 'b');
  assert.equal(h.undo(), 'a');
  assert.equal(h.canUndo(), false);
  assert.equal(h.redo(), 'b');
  h.push('d', 'branch');
  assert.equal(h.canRedo(), false);
  assert.deepEqual(h.entries.map((e) => e.value), ['a', 'b', 'd']);
  assert.equal(h.dropCurrent(), 'b');
});

test('localized prompt marks only the span and splice keeps surrounding text (process 2)', () => {
  const text = 'The cat sat. The dog ran. The end.';
  const span = { start: 13, end: 25, text: 'The dog ran.' };
  const p = composeLocalizedPrompt(text, span, 'make it dramatic');
  assert.match(p, /The cat sat\. <<<SELECTION>>>The dog ran\.<<<END SELECTION>>> The end\./);
  const rep = cleanReplacement('```\nThe hound bolted!\n```', span.text);
  assert.equal(spliceReplacement(text, span, rep), 'The cat sat. The hound bolted! The end.');
});

test('cleanReplacement keeps the selection whitespace', () => {
  assert.equal(cleanReplacement('  new  ', ' old\n'), ' new\n');
});

test('referential prompt inserts numbered delimiters (process 3)', () => {
  const text = 'Alpha beta gamma delta';
  const segs = [
    { type: 'text', text: 'Swap ' },
    { type: 'ref', ref: { kind: 'text', start: 17, end: 22, text: 'delta' } },
    { type: 'text', text: ' and ' },
    { type: 'ref', ref: { kind: 'text', start: 0, end: 5, text: 'Alpha' } },
  ];
  const p = composeReferentialPrompt(text, segs);
  assert.match(p, /⟦R2⟧Alpha⟦\/R2⟧ beta gamma ⟦R1⟧delta⟦\/R1⟧/);
  assert.match(p, /Swap \[R1\] and \[R2\]/);
  assert.equal(stripDelimiters('⟦R1⟧x⟦/R1⟧'), 'x');
  assert.equal(cleanDocument('```text\nhi ⟦R3⟧there⟦/R3⟧\n```'), 'hi there');
});

test('ensureUniqueIds adds missing ids, fixes duplicates, keeps existing (process 6)', () => {
  const svg = '<svg width="200" height="100"><rect id="a"/><rect id="a"/><circle cx="1"/><defs><linearGradient id="g"/></defs><g><path d="M0 0"/></g></svg>';
  const out = ensureUniqueIds(svg);
  const ids = [...out.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('a'));
  assert.match(out, /<circle id="circle-1"/);
  assert.match(out, /<path id="path-1"/);
  assert.match(out, /viewBox="0 0 200 100"/);
  assert.match(out, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.equal(ensureUniqueIds(out), out, 'idempotent');
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('<svg><script>alert(1)</script><rect onclick="x()" /><a href="javascript:bad">x</a></svg>');
  assert.doesNotMatch(s, /script|onclick|javascript/);
});

test('extractSvg validates model output', () => {
  assert.equal(extractSvg('Sure!\n```svg\n<svg><rect/></svg>\n```'), '<svg><rect/></svg>');
  assert.throws(() => extractSvg('no image here'));
  assert.match(prepareSvg('<svg viewBox="0 0 10 10"><rect/></svg>'), /rect id="rect-1"/);
});

test('image edit prompt names selected elements (process 7)', () => {
  const p = composeImageEditPrompt('<svg/>', ['sun', 'sky'], 'apply a gradient');
  assert.match(p, /#sun, #sky/);
  assert.match(p, /apply a gradient/);
});

test('svg prompt replaces references with ids or coordinates (process 8)', () => {
  const segs = [
    { type: 'text', text: 'draw a line from ' },
    { type: 'ref', ref: { kind: 'element', id: 'sun', tag: 'circle' } },
    { type: 'text', text: ' to ' },
    { type: 'ref', ref: { kind: 'point', x: 10, y: 20 } },
  ];
  assert.match(composeSvgPrompt('<svg/>', segs), /draw a line from element #sun \(<circle>\) to point \(10, 20\)/);
});

test('commands abstract references into placeholders and refill (process 9)', () => {
  const segs = [
    { type: 'text', text: 'connect ' },
    { type: 'ref', ref: { kind: 'element', id: 'a', tag: 'rect' } },
    { type: 'text', text: ' and ' },
    { type: 'ref', ref: { kind: 'element', id: 'b', tag: 'rect' } },
  ];
  const cmd = abstractCommand(segs);
  assert.equal(cmd.slots, 2);
  assert.equal(cmd.name, 'connect ‹1› and ‹2›');
  assert.equal(abstractCommand(segs).id, cmd.id, 'stable id for de-duplication');
  const filled = fillCommand(cmd, [{ kind: 'point', x: 1, y: 2 }, { kind: 'element', id: 'c', tag: 'circle' }]);
  assert.match(composeSvgPrompt('<svg/>', filled), /connect point \(1, 2\) and element #c/);
  assert.throws(() => fillCommand(cmd, []));
});

test('stripFences', () => {
  assert.equal(stripFences('```js\nconst a = 1;\n```'), 'const a = 1;');
  assert.equal(stripFences('\n\nplain\n'), 'plain');
});
