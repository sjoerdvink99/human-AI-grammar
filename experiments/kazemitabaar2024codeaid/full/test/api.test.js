// End-to-end over HTTP with the mock model (MOCK_MODEL=1): every process route is reachable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../server/index.js';

let base;
test.before(() => new Promise((r) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); })));
test.after(() => server.close());
const call = async (path, body, sid = 's1') => {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-session': sid }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};

const BUGGY = '#include <stdio.h>\n\nint main(void) {\n    int sum = 0;\n    for (int i = 1; i < 10; i++) {\n        sum += i;\n    }\n    return 0;\n}';

test('V2 flow with mandatory feedback gate', async () => {
  const g = await call('/api/v2/general', { question: 'What is a for loop?' });
  assert.equal(g.status, 200);
  assert.ok(!JSON.stringify(g.data).includes('sum += i'), 'hidden code must not be sent');
  assert.ok(!g.data.answer.includes('```'));
  assert.equal(g.data.functions[0].name, 'printf');
  assert.equal(g.data.followups.length, 3);
  const p = await call('/api/v2/pseudocode', { threadId: g.data.threadId });
  assert.equal(p.data.explanations.length, 4);
  // gate
  const blocked = await call('/api/v2/write', { requirements: 'sum 1..10' });
  assert.equal(blocked.status, 409);
  assert.equal((await call('/api/feedback', { responseId: g.data.responseId, rating: 9 })).status, 400);
  assert.equal((await call('/api/feedback', { responseId: g.data.responseId, rating: 4, reason: 'ok' })).status, 200);
  const f = await call('/api/followup', { threadId: g.data.threadId, question: 'What is a while loop?', suggested: true });
  assert.equal(f.status, 200);
  await call('/api/feedback', { responseId: f.data.responseId, rating: 5 });

  for (const [path, body] of [
    ['/api/v2/context', { code: BUGGY, question: 'why?' }],
    ['/api/v2/write', { requirements: 'sum 1..10' }],
    ['/api/v2/explain', { code: BUGGY }],
    ['/api/v2/fix', { code: BUGGY, context: 'should print the sum' }],
  ]) {
    const r = await call(path, body);
    assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.data));
    assert.ok(!JSON.stringify(r.data).includes('printf(\\"%d'), path + ' leaked hidden code');
    if (path.endsWith('fix')) {
      assert.ok(r.data.fixes.length >= 2);
      assert.ok(r.data.fixes.some((x) => x.kind === 'modified'));
      assert.ok(r.data.fixes.some((x) => x.kind === 'added'));
      assert.ok(r.data.fixes.every((x) => x.explanation));
    }
    if (path.endsWith('explain')) assert.deepEqual(r.data.explanations[0], { line: 1, explanation: 'First line explained' });
    await call('/api/feedback', { responseId: r.data.responseId, rating: 3 });
  }
});

test('V1 flows are not gated', async () => {
  const g = await call('/api/v1/general', { question: 'loops?' }, 's2');
  assert.deepEqual(g.data.keywords, ['for loop', 'printf']);
  for (const action of ['example', 'documentation', 'question']) {
    const r = await call('/api/v1/explore', { threadId: g.data.threadId, keyword: 'printf', action, question: 'how?' }, 's2');
    assert.equal(r.status, 200);
  }
  assert.equal((await call('/api/followup', { threadId: g.data.threadId, question: 'more?' }, 's2')).status, 200);
  assert.equal((await call('/api/v1/context', { code: BUGGY, question: 'q' }, 's2')).status, 200);
  assert.equal((await call('/api/v1/write', { requirements: 'r' }, 's2')).data.subgoals.length, 3);
  assert.equal((await call('/api/v1/explain', { code: BUGGY }, 's2')).status, 200);
  const fx = await call('/api/v1/fix', { code: BUGGY }, 's2');
  assert.deepEqual(Object.keys(fx.data).sort(), ['responseId', 'suggestions']);
  assert.deepEqual((await call('/api/state', null, 's2')).data.pendingFeedback, []);
});
