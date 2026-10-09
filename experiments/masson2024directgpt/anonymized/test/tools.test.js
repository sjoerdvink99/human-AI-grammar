import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composeSpanPrompt,
  spliceSpan,
  composeMultiSpanPrompt,
  cleanupText,
  numberHeadings,
  cleanModelText,
  sanitizeSvg,
  viewBoxOf,
  composeRegionPrompt,
  translateRepeatInstruction,
} from '../shared/tools.js';

const doc = 'The cat sat on the mat. It was happy.';
const r3 = { start: 4, end: 7, text: 'cat' };

test('process 2: compose span prompt contains document, span and instruction', () => {
  const p = composeSpanPrompt(doc, r3, 'make it a dog');
  assert.match(p, /<selected_passage>cat<\/selected_passage>/);
  assert.match(p, /make it a dog/);
  assert.match(p, /The cat sat on the mat/);
});

test('process 2: splice replaces exactly the span', () => {
  assert.equal(spliceSpan(doc, r3, 'dog'), 'The dog sat on the mat. It was happy.');
  assert.throws(() => spliceSpan(doc, { start: 0, end: 3, text: 'cat' }, 'x'));
});

test('process 3: multi-span prompt lists every passage', () => {
  const p = composeMultiSpanPrompt(doc, 'be formal', [r3, { start: 24, end: 26, text: 'It' }]);
  assert.match(p, /passage n="1"[^>]*>cat/);
  assert.match(p, /passage n="2"[^>]*>It/);
});

test('process 5: cleanup normalises whitespace and typography', () => {
  const out = cleanupText('Hello  "world"...   \n\n\n\nIt\'s -- fine  ');
  assert.equal(out, 'Hello “world”…\n\nIt’s — fine\n');
});

test('process 5: numberHeadings numbers sections under a single title and is idempotent', () => {
  const src = '# Title\n\n## Intro\ntext\n### Detail\n## End\n';
  const once = numberHeadings(src);
  assert.equal(once, '# Title\n\n## 1 Intro\ntext\n### 1.1 Detail\n## 2 End\n');
  assert.equal(numberHeadings(once), once);
});

test('cleanModelText strips a code fence', () => {
  assert.equal(cleanModelText('```markdown\nhi\n```'), 'hi');
});

test('process 6: sanitizeSvg removes scripts/handlers, adds viewBox and ids', () => {
  const raw = 'Here you go:\n```svg\n<svg width="400" height="300"><script>alert(1)</script><rect x="1" onclick="x()" width="5" height="5"/><circle id="sun" r="3"/><image href="http://evil/x.png"/></svg>\n```';
  const s = sanitizeSvg(raw);
  assert.ok(!/script|onclick|evil/.test(s));
  assert.deepEqual(viewBoxOf(s), [0, 0, 400, 300]);
  assert.match(s, /<rect id="e1"/);
  assert.match(s, /<circle id="sun"/);
  assert.throws(() => sanitizeSvg('no svg here'));
});

test('processes 7-9: region prompt and repeat translation', () => {
  const svg = '<svg viewBox="0 0 800 600"><rect id="a"/></svg>';
  const p = composeRegionPrompt(svg, [{ x: 10, y: 20, w: 30, h: 40, elements: [{ id: 'a', tag: 'rect' }] }], 'make it red');
  assert.match(p, /Region 1: x=10 y=20 width=30 height=40; elements overlapping it: rect#a/);
  assert.match(p, /make it red/);
  assert.match(translateRepeatInstruction('make it red'), /Previous instruction: "make it red"/);
});
