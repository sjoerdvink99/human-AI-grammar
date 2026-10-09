import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../server/compose.js';
import * as ops from '../server/operations.js';
import { server } from '../server/server.js';

const r4 = 'The sea was calm. The keeper climbed the stairs. Night fell.';
const sel = { start: 18, end: 47 }; // "The keeper climbed the stairs"

test('splitAt isolates the selected span', () => {
  const p = C.splitAt(r4, sel);
  assert.equal(p.selected, 'The keeper climbed the stairs');
  assert.equal(p.before + p.selected + p.after, r4);
});

test('compose steps include only their input representations', () => {
  assert.match(C.composeR9(r4, sel), /<selection>The keeper climbed the stairs<\/selection>/);
  assert.match(C.composeR17(r4, sel, 'make it ominous'), /make it ominous/);
  assert.match(C.composeR6(r4, { start: 17, end: 17 }), /<selection><\/selection>/);
  assert.match(C.composeR22(r4), /exactly 4 strings/);
  assert.match(C.composeR25(r4, 'Describe the storm'), /Describe the storm/);
});

test('parseStringList validates model list output', () => {
  assert.deepEqual(ops.parseStringList('```json\n["a", "b", "c", "d"]\n```', 3), ['a', 'b', 'c']);
  assert.deepEqual(ops.parseStringList('Here: ["x", "", 3, "y"]', 3), ['x', 'y']);
  assert.throws(() => ops.parseStringList('no list', 3));
  assert.throws(() => ops.parseStringList('[]', 3));
});

test('operations reject invalid inputs', async () => {
  await assert.rejects(ops.rewriteSelection({ r4, r8: { start: 5, end: 5 } }), /Select some text/);
  await assert.rejects(ops.rewriteSelection({ r4, r8: { start: 0, end: 999 } }), /valid range/);
  await assert.rejects(ops.customRewrite({ r4, r15: sel, r16: '  ' }), /r16 is required/);
  await assert.rejects(ops.generateDraft({ r1: '' }), /r1 is required/);
});

test('every process endpoint works end to end (mock model)', async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
  try {
    assert.ok((await post('/api/p1/draft', { r1: 'a poem' })).r3);
    assert.equal((await post('/api/p2/continue', { r4, r5: sel })).r7.length, 3);
    assert.equal((await post('/api/p3/rewrite', { r4, r8: sel })).r10.length, 3);
    assert.equal((await post('/api/p5/expand', { r4, r12: sel })).r14.length, 3);
    assert.equal((await post('/api/p6/custom', { r4, r15: sel, r16: 'shorter' })).r18.length, 3);
    assert.ok((await post('/api/p7/freeform', { r4, r19: 'summarize' })).r21);
    const { r23 } = await post('/api/p8/suggest', { r4 });
    assert.equal(r23.length, 4);
    assert.ok((await post('/api/p8/follow', { r4, r24: r23[0] })).r26);
    const html = await fetch(base + '/').then((r) => r.text());
    assert.match(html, /System X/);
  } finally {
    server.close();
  }
});
