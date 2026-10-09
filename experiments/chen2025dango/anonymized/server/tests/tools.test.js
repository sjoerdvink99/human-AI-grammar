import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evaluateCode, executeTraced } from '../tools.js';
import { parseJsonLoose } from '../llm.js';

const csv = fs.readFileSync(new URL('../../web/public/samples/orders.csv', import.meta.url), 'utf8');
const tables = [{ name: 'orders', csv }];

test('tool_2 evaluate passes valid code', async () => {
  const code = 'def transform(tables):\n    # Step 1: Keep completed orders\n    done = tables["orders"][tables["orders"].status == "completed"]\n    return done\n';
  const r = await evaluateCode({ tables, code });
  assert.equal(r.ok, true);
  assert.ok(r.outputPreview.columns.includes('amount'));
});

test('tool_2 evaluate reports runtime error with line', async () => {
  const code = 'def transform(tables):\n    # Step 1: bad\n    return tables["orders"]["nope"].to_frame()\n';
  const r = await evaluateCode({ tables, code });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].kind, 'runtime');
  assert.equal(r.errors[0].line, 3);
});

test('tool_2 evaluate reports syntax error', async () => {
  const r = await evaluateCode({ tables, code: 'def transform(tables)\n  return 1' });
  assert.equal(r.errors[0].kind, 'syntax');
});

test('tool_4 execute collects intermediates incl. sources', async () => {
  const code = 'def transform_traced(tables, trace):\n    done = tables["orders"][tables["orders"].status == "completed"]\n    trace("done", done, ["orders"], 1, "Keep completed")\n    out = done.groupby("customer_id", as_index=False).amount.sum()\n    trace("result", out, ["done"], 2, "Sum")\n    return out\n';
  const r = await executeTraced({ tables, tracedCode: code });
  assert.equal(r.error, null);
  assert.deepEqual(r.intermediates.map((t) => t.name), ['orders', 'done', 'result']);
});

test('parseJsonLoose strips fences', () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
});
