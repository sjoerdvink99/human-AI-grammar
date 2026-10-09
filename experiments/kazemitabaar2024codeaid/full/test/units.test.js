import test from 'node:test';
import assert from 'node:assert/strict';
import { matchLines, assignChangeLabels } from '../server/diff.js';
import { normalizeCode } from '../server/normalize.js';
import { extractPseudocode, extractLineComments, extractFixExplanations, extractKeywords, stripCodeBlocks, leaksCode, cRatio } from '../server/parse.js';
import { matchFunctionDocs } from '../server/cdocs.js';

test('normalizeCode (tool_1 modify)', () => {
  assert.equal(normalizeCode('\r\n\tint x;  \r\n\n\n\nreturn 0;\n'), '    int x;\n\nreturn 0;');
});

test('matchLines + assignChangeLabels (tool_2 match, tool_1 assign)', () => {
  const buggy = 'int main() {\n  int s = 0;\n  for (i=0;i<10;i++)\n  return 0;\n}';
  const fixed = 'int main() {\n  int s = 0;\n  for (int i=1;i<=10;i++) s += i;\n  printf("%d", s);\n  return 0;\n}';
  const ops = matchLines(buggy, fixed);
  const { annotated, labels } = assignChangeLabels(buggy, fixed, ops);
  assert.deepEqual(labels, [
    { id: 1, kind: 'modified', lines: [3], insertAfter: null },
    { id: 2, kind: 'added', lines: [], insertAfter: 3 },
  ]);
  assert.match(annotated, /for \(i=0;i<10;i\+\+\) \/\*#1 MODIFIED\*\/\n\/\*#2 ADDED\*\//);
  const add = assignChangeLabels('a\nc', 'a\nb\nc', matchLines('a\nc', 'a\nb\nc'));
  assert.deepEqual(add.labels, [{ id: 1, kind: 'added', lines: [], insertAfter: 1 }]);
  assert.equal(add.annotated, 'a\n/*#1 ADDED*/\nc');
  const rem = assignChangeLabels('a\nx\nc', 'a\nc', matchLines('a\nx\nc', 'a\nc'));
  assert.equal(rem.labels[0].kind, 'removed');
});

test('extractFixExplanations', () => {
  const m = extractFixExplanations('x /*#1 MODIFIED: Check the bound.*/\n/*#2 ADDED: Print it. */');
  assert.equal(m.get(1), 'Check the bound.');
  assert.equal(m.get(2), 'Print it.');
});

test('extractPseudocode and C detection', () => {
  const r = extractPseudocode('set total to 0 ||| Start.\n  loop over items ||| Each item.\nend');
  assert.equal(r.pseudocode, 'set total to 0\n  loop over items\nend');
  assert.deepEqual(r.explanations, [{ line: 1, explanation: 'Start.' }, { line: 2, explanation: 'Each item.' }]);
  assert.ok(cRatio('int x = 0;\nprintf("%d", x);') > 0.9);
  assert.equal(cRatio('set x to zero\nprint x'), 0);
});

test('extractLineComments aligns to original lines', () => {
  const orig = 'int main(void) {\n    int x = 1;\n    return x;\n}';
  const expl = '```c\nint main(void) {\n    int x = 1; /*@ declares x @*/\n    return x;\n    /*@ returns x @*/\n}\n```';
  assert.deepEqual(extractLineComments(orig, expl), [{ line: 2, explanation: 'declares x' }, { line: 3, explanation: 'returns x' }]);
});

test('keywords, code stripping, leak detection, docs lookup', () => {
  const k = extractKeywords('Use [[malloc]] and [[free]] with [[malloc]].');
  assert.deepEqual(k.keywords, ['malloc', 'free']);
  assert.equal(k.answer, 'Use malloc and free with malloc.');
  assert.equal(stripCodeBlocks('a\n```c\nint x;\n```\nb'), 'a\n_(code withheld)_\nb');
  assert.ok(leaksCode('write for (int i = 1; i <= 10; i++) here', 'for (int i = 1; i <= 10; i++) {'));
  const d = matchFunctionDocs(['printf()', 'nope', 'printf']);
  assert.equal(d.length, 2);
  assert.equal(d[0].doc.header, '<stdio.h>');
  assert.equal(d[1].documented, false);
});
