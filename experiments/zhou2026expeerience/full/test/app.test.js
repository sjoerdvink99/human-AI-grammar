import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.MODEL_PROVIDER = 'mock';
process.env.EXAMPLES_FILE = path.join(os.tmpdir(), `systemx-test-${Date.now()}.json`);
const { createApp } = await import('../server.js');
const { validateSolutionSteps } = await import('../src/compose.js');
const { validateSampleTables } = await import('../src/operations.js');

const server = createApp().listen(0);
const base = `http://localhost:${server.address().port}`;
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
test.after(() => server.close());

test('process 1 end to end, with process 3 and 4 loops', async () => {
  const c = await post('/api/context-candidates', { topics: 'JOIN, GROUP BY' });
  assert.equal(c.body.contextCandidates.length, 3);
  const context = c.body.contextCandidates[0];
  const fb = await post('/api/context-feedback', { context });
  assert.ok(fb.body.contextFeedback.clarity);
  const fb2 = await post('/api/context-feedback', { context: context + ' Each loan has a due date.' });
  assert.equal(fb2.status, 200);
  const p = await post('/api/problem-candidates', { context });
  const problemDescription = p.body.problemCandidates[1];
  const s = await post('/api/table-schemas', { context, problemDescription });
  const tableSchemas = s.body.tableSchemas;
  tableSchemas[0].columns.push({ name: 'email', type: 'text', constraint: '' });
  const d = await post('/api/sample-tables', { context, problemDescription, tableSchemas });
  assert.deepEqual(d.body.sampleTables[0].columns, ['member_id', 'name', 'email']);
  const sql1 = 'SELECT m.name, COUNT(*) FROM members m JOIN loans l ON l.member_id = m.member_id';
  const k1 = await post('/api/code-feedback', { context, problemDescription, sqlSolution: sql1, tableSchemas, sampleTables: d.body.sampleTables });
  assert.equal(k1.body.codeFeedback.verdict, 'needs_revision');
  const sql2 = sql1 + ' GROUP BY m.name';
  const k2 = await post('/api/code-feedback', { context, problemDescription, sqlSolution: sql2, recheck: true });
  assert.equal(k2.body.codeFeedback.verdict, 'accepted');
  const w = await post('/api/worked-examples', {
    topics: 'JOIN, GROUP BY', context, problemDescription, tableSchemas, sampleTables: d.body.sampleTables, sqlSolution: sql2,
    solutionSteps: [{ explanation: 'Join members to loans', snippet: 'JOIN loans l\n ON l.member_id = m.member_id' }],
  });
  assert.equal(w.status, 200);
  const peers = await (await fetch(base + '/api/peer-examples')).json();
  const join = peers.topics.find((t) => t.topic === 'JOIN');
  assert.ok(join.examples.some((e) => e.id === w.body.workedExample.id));
  const one = await (await fetch(base + '/api/peer-examples/' + w.body.workedExample.id)).json();
  assert.equal(one.peerExample.context, context);
});

test('validation rejects bad input', async () => {
  assert.equal((await post('/api/context-candidates', { topics: '' })).status, 422);
  assert.throws(() => validateSolutionSteps([{ explanation: 'x', snippet: 'DELETE FROM t' }], 'SELECT 1'), /must be part/);
  assert.throws(() => validateSampleTables([{ table: 'a', columns: ['x'], rows: [['1']] }], [{ name: 'a', columns: [{ name: 'y', type: 'INT' }] }]), /does not match/);
  assert.equal((await post('/api/table-schemas', { context: 'c', problemDescription: '' })).status, 422);
});
