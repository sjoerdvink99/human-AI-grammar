import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnswer, validateAnswerRequest } from '../server/model.js';

const png = 'data:image/png;base64,iVBORw0KGgo=';

test('validateAnswerRequest accepts a complete request', () => {
  assert.deepEqual(validateAnswerRequest({ snapshot: png, systemPrompt: 'x', question: 'what is this?' }), []);
});

test('validateAnswerRequest rejects missing pieces', () => {
  const errs = validateAnswerRequest({ snapshot: 'http://x', systemPrompt: '', question: ' ' });
  assert.equal(errs.length, 3);
});

test('cleanAnswer strips markdown for speech', () => {
  assert.equal(cleanAnswer('**Red** mug.\n- on a _table_'), 'Red mug. on a table');
});
