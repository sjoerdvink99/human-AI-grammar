import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../lib/compose.js';

const story = 'The rain fell on the old town. Maria closed the shop early.';

test('seed prompt includes writing prompt and few-shot examples', () => {
  const p = C.composeSeedPrompt({ writingPrompt: 'A dragon opens a bakery' });
  assert.match(p, /A dragon opens a bakery/);
  assert.ok((p.match(/Writing prompt:/g) || []).length >= 4);
});

test('continuation prompt marks the cursor', () => {
  const p = C.composeContinuationPrompt({ story, cursor: { pos: 30 } });
  assert.match(p, /old town\.\[CURSOR\] Maria/);
});

test('span prompts mark the selected passage', () => {
  const span = { start: 4, end: 8 }; // "rain"
  for (const f of [C.composeReplacementPrompt, C.composeElaborationPrompt]) {
    assert.match(f({ story, span }), /The \{\{rain\}\} fell/);
  }
  const r = C.composeRewritePrompt({ story, span, styleRequest: 'more melodramatic' });
  assert.match(r, /Rewrite it to be: more melodramatic/);
});

test('custom and meta prompts include the story', () => {
  assert.match(C.composeCustomPrompt({ story, request: 'Name the shop' }), /Request: Name the shop/);
  assert.match(C.composeMetaPrompt({ story }), /Maria closed the shop/);
});

test('parseItems handles JSON, fenced JSON, and plain lists', () => {
  assert.deepEqual(C.parseItems('{"items":["a","b","a","c","d"]}'), ['a', 'b', 'c']);
  assert.deepEqual(C.parseItems('```json\n{"items":["x"]}\n```'), ['x']);
  assert.deepEqual(C.parseItems('1. one\n2. two'), ['one', 'two']);
});

test('parseText extracts text field or falls back to raw', () => {
  assert.equal(C.parseText('{"text":" Hello. "}'), 'Hello.');
  assert.equal(C.parseText('Just text'), 'Just text');
});
