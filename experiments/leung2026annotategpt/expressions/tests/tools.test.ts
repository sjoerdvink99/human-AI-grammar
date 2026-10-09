import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Stroke, Word } from '../src/types.ts';
import { addStrokeToClusters } from '../src/ink/compose.ts';
import { assignStrokeType } from '../src/ink/assign.ts';
import { wordsForStroke } from '../src/ink/extract.ts';
import { findQuote, locateSuggestions } from '../src/doc/locate.ts';
import { matchHistory } from '../src/ink/matchHistory.ts';
import { extractJson } from '../server/llm.ts';

// two lines of words, 20px tall, at y=100 and y=130
const text = 'the quick brown fox jumps over the lazy dog again and again';
const words: Word[] = text.split(' ').map((t, i) => ({
  i, text: t, page: 0, x: 100 + (i % 6) * 70, y: i < 6 ? 100 : 130, w: 60, h: 20, line: i < 6 ? 1 : 2,
}));
const line = (x0: number, y0: number, x1: number, y1: number, t = 0): Stroke => ({
  id: `s${t}`, page: 0, t0: t, t1: t + 100,
  points: Array.from({ length: 20 }, (_, k) => ({ x: x0 + ((x1 - x0) * k) / 19, y: y0 + ((y1 - y0) * k) / 19, t: t + k })),
});
const circle = (cx: number, cy: number, rx: number, ry: number): Stroke => ({
  id: 'c', page: 0, t0: 0, t1: 100,
  points: Array.from({ length: 40 }, (_, k) => ({ x: cx + rx * Math.cos((k / 39) * 2 * Math.PI), y: cy + ry * Math.sin((k / 39) * 2 * Math.PI), t: k })),
});

test('compose groups nearby strokes drawn close in time, separates distant ones', () => {
  let cs = addStrokeToClusters([], line(100, 122, 300, 122, 0), () => 'a');
  cs = addStrokeToClusters(cs, line(100, 126, 300, 126, 500), () => 'b');
  assert.equal(cs.length, 1);
  cs = addStrokeToClusters(cs, line(100, 400, 300, 400, 10_000), () => 'c');
  assert.equal(cs.length, 2);
});

test('assign recognises underline, strikethrough, circle, bracket', () => {
  assert.equal(assignStrokeType(line(100, 123, 290, 123), words, 100, 510), 'underline');
  assert.equal(assignStrokeType(line(100, 110, 290, 110), words, 100, 510), 'strikethrough');
  assert.equal(assignStrokeType(circle(200, 110, 60, 20), words, 100, 510), 'circle');
  assert.equal(assignStrokeType(line(80, 95, 82, 155), words, 100, 510), 'bracket');
});

test('extract finds the underlined words', () => {
  const ws = wordsForStroke(line(100, 123, 290, 123), 'underline', words);
  assert.deepEqual(ws.map((w) => w.text), ['the', 'quick', 'brown']);
});

test('locate matches exact and fuzzy quotes', () => {
  assert.deepEqual(findQuote('lazy dog again', words), { start: 7, end: 9, score: 1 });
  assert.ok(findQuote('The lazy, DOG again!', words));
  const { located, unmatched } = locateSuggestions(
    [{ quote: 'jumps over the', explanation: 'x' }, { quote: 'not in the text at all', explanation: 'y' }],
    words, 'p', () => 'id',
  );
  assert.equal(located.length, 1);
  assert.equal(located[0].rects.length, 2); // spans two lines
  assert.equal(unmatched.length, 1);
});

test('history match prefers same stroke type and overlapping words', () => {
  const h = [
    { id: '1', text: 'street trees cooling', strokeTypes: ['underline' as const], purpose: 'A', createdAt: '' },
    { id: '2', text: 'unrelated', strokeTypes: ['circle' as const], purpose: 'B', createdAt: '' },
  ];
  assert.deepEqual(matchHistory('trees provide cooling', ['underline'], h).map((x) => x.id), ['1']);
});

test('extractJson handles fenced output', () => {
  assert.deepEqual(extractJson('Sure:\n```json\n{"a":[1]}\n```'), { a: [1] });
});
