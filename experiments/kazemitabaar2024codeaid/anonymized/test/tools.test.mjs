import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../lib/tools.mjs';
import { validate } from '../lib/llm.mjs';
import { redactCode, stripFences } from '../lib/processes.mjs';

test('normalizeCode (P10 tool modify)', () => {
  assert.equal(T.normalizeCode('a = 1  \r\n\tb = 2\n\n'), 'a = 1\n    b = 2');
});

test('extractLineExplanations (P2/P6/P7 extract)', () => {
  const r = T.extractLineExplanations('Sums a list.\nLine 1: init.\nLines 2-3: loop\n  and add.\n**Line 4**: print.');
  assert.equal(r.overview, 'Sums a list.');
  assert.deepEqual(r.lines.map((l) => l.line), [1, 2, 3, 4]);
  assert.equal(r.lines[1].text, 'loop and add.');
  assert.equal(T.selectLine(r.lines, 3), 'loop and add.');
  assert.equal(T.selectLine(r.lines, 9), null);
});

test('extractAnnotations / alignAnnotations (P8/P10/P18 extract)', () => {
  const orig = 'x = 1\nprint(x)';
  const annotated = 'x = 1  #> set x\n\nprint(x) #> show it';
  assert.deepEqual(T.extractAnnotations('a #> b').lines, [{ line: 1, text: 'b' }]);
  assert.deepEqual(T.alignAnnotations(orig, annotated), [{ line: 1, text: 'set x' }, { line: 2, text: 'show it' }]);
});

test('extractKeyPoints (P15 extract)', () => {
  const r = T.extractKeyPoints('Para one.\n\nPara two.\n- point a\n* point b');
  assert.equal(r.answer, 'Para one.\n\nPara two.');
  assert.deepEqual(r.points, ['point a', 'point b']);
});

test('matchDocs + selectDoc (P4 tool_3 match, P5 select)', () => {
  const m = T.matchDocs(['len', 'str.split', 'split()', 'nonexistent', 'sorted()']);
  assert.deepEqual(m.map((d) => d.name), ['len', 'str.split', 'sorted']);
  assert.equal(T.selectDoc(m, 'str.split').name, 'str.split');
});

test('diffLines + assignLabels (P10 tool_2 match, tool_1 assign)', () => {
  const ops = T.diffLines('a\nb\nc', 'a\nB\nc\nd');
  assert.deepEqual(ops.map((o) => o.op), ['same', 'del', 'add', 'same', 'add']);
  const { merged, labels } = T.assignLabels(ops);
  assert.equal(merged.split('\n')[1], '- b');
  assert.deepEqual(labels, ['unchanged', 'removed', 'added', 'unchanged', 'added']);
});

test('cards and follow-up loop (P1 compose, P12/13 compose)', () => {
  const c = T.composeCard('general', { question: 'q', answer: 'a' });
  const c2 = T.appendToThread(c, 'f', 'g');
  assert.equal(c2.id, c.id);
  assert.equal(c2.version, 2);
  assert.equal(c.thread.length, 0);
  assert.match(T.cardToContext(c2), /Follow-up question: f/);
});

test('P19 hints-only select and redaction', () => {
  assert.deepEqual(T.selectHintsOnly({ fixed_code: 'x', hints: ['h1', ' '] }), { hints: ['h1'] });
  assert.equal(redactCode('try: total = total + item', 'total = total + item', 'total = item'), 'try: […]');
});

test('validate model outputs', () => {
  const schema = { type: 'object', properties: { a: { type: 'array', items: { type: 'string' } } }, required: ['a'] };
  validate({ a: ['x'] }, schema);
  assert.throws(() => validate({ a: [1] }, schema));
  assert.throws(() => validate({}, schema));
  assert.equal(stripFences('```python\nx\n```'), 'x\n');
});
