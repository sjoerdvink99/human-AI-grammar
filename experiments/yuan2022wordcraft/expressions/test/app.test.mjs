import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../lib/compose.mjs';
import { validateList, cleanText } from '../lib/operations.mjs';
import { createServer } from '../server.mjs';

const story = 'The rain fell. Mara opened the door. A stranger stood there.';

test('compose: continuation prompt marks cursor', () => {
  const p = C.composeContinuationPrompt(story, 14);
  assert.match(p, /The rain fell\.<cursor\/> Mara/);
});

test('compose: span prompts mark selection and reject bad spans', () => {
  const span = { start: 15, end: 36 };
  assert.match(C.composeReplacementPrompt(story, span), /<replace>Mara opened the door\.<\/replace>/);
  assert.match(C.composeElaborationPrompt(story, span), /<elaborate>/);
  assert.match(C.composeRewritePrompt(story, span, 'more ominous'), /more ominous/);
  assert.throws(() => C.composeReplacementPrompt(story, { start: 5, end: 5 }));
  assert.throws(() => C.composeRewritePrompt(story, span, '  '));
});

test('validation: trims, unquotes, dedupes, drops the original', () => {
  assert.equal(cleanText('  "Hello there."  '), 'Hello there.');
  assert.deepEqual(validateList(['a', ' A ', '', 'orig', 'b'], { exclude: 'orig' }), ['a', 'b']);
  assert.throws(() => validateList(['', ' ']));
});

test('API: every route responds (mock provider)', async () => {
  const server = createServer().listen(0);
  const port = server.address().port;
  const post = (p, body) => fetch(`http://localhost:${port}${p}`, { method: 'POST', body: JSON.stringify(body) }).then(async (r) => [r.status, await r.json()]);
  const span = { start: 15, end: 36 };
  try {
    assert.equal((await post('/api/opening', { writing_prompt: 'a ghost story' }))[1].opening, 'mock opening');
    assert.equal((await post('/api/continue', { story, cursor: 14 }))[1].continuations.length, 3);
    assert.equal((await post('/api/replace', { story, span }))[1].alternatives.length, 3);
    assert.equal((await post('/api/elaborate', { story, span }))[1].elaborations.length, 3);
    assert.equal((await post('/api/rewrite', { story, span, style_request: 'funny' }))[1].rewrites.length, 3);
    assert.equal((await post('/api/custom', { story, custom_request: 'name the stranger' }))[1].custom_output, 'mock output');
    assert.equal((await post('/api/suggest', { story }))[1].suggested_requests.length, 4);
    assert.equal((await post('/api/followup', { story, suggested_request: 'x' }))[1].followup_output, 'mock output');
    const [status, err] = await post('/api/replace', { story, span: { start: 3, end: 2 } });
    assert.equal(status, 400); assert.ok(err.error);
  } finally { server.close(); }
});
