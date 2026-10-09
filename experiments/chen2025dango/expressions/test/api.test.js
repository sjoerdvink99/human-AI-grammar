// Walks every process through the HTTP API with the mock model (MOCK_MODEL=1).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../server/index.js';
import { SAMPLE_TABLES as tables } from '../public/samples.js';

let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.on('listening', r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());
const post = async (p, body) => {
  const r = await fetch(`${base}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  assert.ok(r.ok, JSON.stringify(j));
  return j;
};

test('processes 1–7 end to end', async () => {
  // 1: demo -> diffs
  const demo = { name: 'orders', columns: tables[1].columns.map((name, id) => ({ id, name })), rows: tables[1].rows.slice(0, 3).map((cells, id) => ({ id, cells })) };
  const { tableDiffs } = await post('diffs', { tables, demoTables: [demo] });
  assert.ok(tableDiffs.length >= 1);
  // 2: clarify -> answer -> compose -> clarify again (mock returns no questions once history has a user turn)
  const ctx = { tables, tableDiffs, chatInstruction: 'keep a few rows', chatHistory: [] };
  const { questions } = await post('clarify', ctx);
  assert.equal(questions.length, 1);
  const { chatHistory } = await post('compose', { chatHistory: [], answers: [{ ...questions[0], answer: '3' }] });
  const again = await post('clarify', { ...ctx, chatHistory });
  assert.equal(again.questions.length, 0);
  // 3: intent -> plan -> script -> check -> (4: repair -> check) -> explain
  const { intent } = await post('intent', { ...ctx, chatHistory });
  const { plan } = await post('plan', { tables, intent });
  const { script } = await post('script', { tables, plan });
  const c1 = (await post('check', { tables, script })).syntaxCheck;
  assert.equal(c1.ok, false);
  const { script: fixed } = await post('repair', { tables, script, syntaxCheck: c1 });
  assert.equal((await post('check', { tables, script: fixed })).syntaxCheck.ok, true);
  const { explanation } = await post('explain', { script: fixed });
  assert.equal(explanation.length, 1);
  // 5 and 6: revise
  const r5 = await post('revise', { mode: 'explanation', tables, script: fixed, explanation: [{ ...explanation[0], text: 'keep 2 rows', edited: true }] });
  assert.ok(r5.script);
  const r6 = await post('revise', { mode: 'feedback', tables, script: fixed, explanation, feedback: 'fewer rows' });
  assert.ok(r6.script);
  // 7: python -> execute -> provenance
  const { pythonCode } = await post('python', { tables, script: fixed });
  const ex = await post('execute', { tables, script: fixed, pythonCode });
  assert.equal(ex.ok, true, ex.error);
  assert.equal(ex.resultTables[0].rows.length, 3);
  const { provenance } = await post('provenance', { tables, script: fixed, resultTables: ex.resultTables });
  assert.ok(provenance.nodes.some((n) => n.id === 'first_rows' && n.kind === 'output'));
});
