// End-to-end pipeline test with the offline fake model (no CLI calls).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SYSTEMX_FAKE_MODEL = '1';
const pipeline = await import('../server/pipeline.js');

const tables = [{ name: 'orders', columns: ['order_id', 'qty'], rows: [[1, 3], [2, 1], [3, 2]] }];

test('process 2: clarify returns questions, then clear', async () => {
  const q = await pipeline.clarifyRound({ tables, table_diffs: [], chat_instruction: 'AMBIGUOUS sort', chat_history: [] });
  assert.equal(q.clear, false);
  assert.equal(q.questions[0].options.length, 2);
  const c = await pipeline.clarifyRound({ tables, table_diffs: [], chat_instruction: 'AMBIGUOUS sort', chat_history: [{ role: 'user', text: 'descending' }] });
  assert.equal(c.clear, true);
});

test('processes 3 + 4: synthesize, fail syntax check, repair, explain', async () => {
  const evs = [];
  await pipeline.synthesize({ tables, table_diffs: [], chat_instruction: 'sort', chat_history: [] }, (e) => evs.push(e));
  const types = evs.map((e) => e.type);
  for (const t of ['intent', 'plan', 'script', 'syntax_check', 'explanation']) assert.ok(types.includes(t), t);
  const checks = evs.filter((e) => e.type === 'syntax_check');
  assert.equal(checks[0].syntax_check.ok, false);
  assert.equal(checks.at(-1).syntax_check.ok, true);
  const exp = evs.find((e) => e.type === 'explanation');
  assert.ok(exp.ok);
  assert.match(exp.explanation.steps[0].text, /descending/);
});

test('processes 5/6: revise from feedback', async () => {
  const evs = [];
  await pipeline.revise({ mode: 'feedback', tables, script: 'result = sort_rows(orders, ["order_id"])', explanation: { steps: [{ text: 'x' }] }, feedback: 'descending please' }, (e) => evs.push(e));
  assert.ok(evs.find((e) => e.type === 'explanation').ok);
});

test('process 7: run produces result tables and provenance', async () => {
  const evs = [];
  await pipeline.run({ tables, script: 'result = sort_rows(orders, ["qty"], descending=true)' }, (e) => evs.push(e));
  const rt = evs.find((e) => e.type === 'result_tables');
  assert.ok(rt.ok, rt.error);
  const res = rt.result_tables.find((t) => t.name === 'result');
  assert.deepEqual(res.rows.map((r) => r[1]), [3, 2, 1]);
  const prov = evs.find((e) => e.type === 'provenance').provenance;
  assert.equal(prov.edges.length, 1);
});
