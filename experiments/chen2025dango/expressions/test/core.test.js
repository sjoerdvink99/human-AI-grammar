import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntaxCheck, explain, provenance, parseScript } from '../server/dsl.js';
import { extractDiffs, composeAnswers } from '../server/diff.js';
import { executePython } from '../server/execute.js';
import { SAMPLE_TABLES } from '../public/samples.js';

const tables = SAMPLE_TABLES;

const GOOD = `joined = join(orders, customers, ["customer_id"], "left")
with_total = derive(joined, "total", "quantity * unit_price")
by_country = group(with_total, ["country"], {"revenue": "sum(total)", "n": "count(*)"})
ranked = sort(by_country, ["revenue"], "desc")`;

test('tool_2 evaluate accepts a valid script', () => {
  const r = syntaxCheck(GOOD, tables);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.steps, 4);
});

test('tool_2 evaluate reports structural and schema errors with lines', () => {
  const r = syntaxCheck(`a = filter(orders, "quantity > 1")
b = sort(a, ["no_such_col"], "up")
c = frobnicate(b)
orders = limit(a, 3)
d = select(zzz, ["x"])
e = join(orders, customers, ["customer_id"]`, tables);
  assert.equal(r.ok, false);
  const lines = r.errors.map((e) => e.line);
  for (const l of [2, 3, 4, 5, 6]) assert.ok(lines.includes(l), `expected error on line ${l}: ${JSON.stringify(r.errors)}`);
  assert.ok(!lines.includes(1));
});

test('tool_3 translate explains every step', () => {
  const ex = explain(GOOD);
  assert.equal(ex.length, 4);
  assert.match(ex[0].text, /Combine \*\*orders\*\* with \*\*customers\*\*/);
  assert.match(ex[3].text, /descending/);
});

test('tool_5 extract builds a provenance DAG', () => {
  const p = provenance(GOOD, ['orders', 'customers']);
  assert.deepEqual(p.nodes.map((n) => n.id), ['orders', 'customers', 'joined', 'with_total', 'by_country', 'ranked']);
  assert.equal(p.nodes.find((n) => n.id === 'ranked').kind, 'output');
  assert.equal(p.edges.filter((e) => e.to === 'joined').length, 2);
});

test('tool_1 extract finds demonstrated edits', () => {
  const t = tables[0];
  const demo = {
    name: t.name,
    columns: [{ id: 0, name: 'customer_id' }, { id: 1, name: 'name' }, { id: 2, name: 'country' }, { id: null, name: 'first' }],
    rows: t.rows.map((r, id) => ({ id, cells: [r[0], r[1], r[2] === 'nl' ? 'NL' : r[2], 'x'] })).filter((r) => r.id !== 6),
  };
  const d = extractDiffs(tables, [demo]);
  const kinds = d.map((x) => x.kind);
  assert.ok(kinds.includes('column_deleted'));   // signup_date
  assert.ok(kinds.includes('column_renamed'));   // full_name -> name
  assert.ok(kinds.includes('column_added'));     // first
  assert.ok(kinds.includes('row_deleted'));      // duplicate row 6
  assert.deepEqual(d.find((x) => x.kind === 'cell_changed'), { table: 'customers', kind: 'cell_changed', row: 2, column: 'country', before: 'nl', after: 'NL' });
});

test('tool_1 compose folds answers into the history', () => {
  const h = composeAnswers([{ role: 'user', text: 'hi' }], [{ id: 'q1', question: 'Which?', answer: 'A' }]);
  assert.equal(h.length, 3);
  assert.equal(h[1].kind, 'question');
  assert.equal(h[2].text, 'A');
});

test('tool_4 execute runs pandas code and returns result tables', async () => {
  const code = `tables["joined"] = tables["orders"].merge(tables["customers"], on="customer_id", how="left")
tables["with_total"] = tables["joined"].assign(total=tables["joined"]["quantity"] * tables["joined"]["unit_price"])
tables["by_country"] = tables["with_total"].groupby(["country"], as_index=False).agg(revenue=("total", "sum"), n=("total", "size"))
tables["ranked"] = tables["by_country"].sort_values(["revenue"], ascending=False)`;
  const outputs = parseScript(GOOD).steps.map((s) => s.out);
  const r = await executePython({ tables, pythonCode: code, outputs });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.resultTables.map((t) => t.name), outputs);
  const ranked = r.resultTables.at(-1);
  assert.deepEqual(ranked.columns, ['country', 'revenue', 'n']);
});

test('tool_4 execute reports Python errors', async () => {
  const r = await executePython({ tables, pythonCode: 'raise ValueError("boom")', outputs: ['x'] });
  assert.equal(r.ok, false);
  assert.match(r.error, /boom/);
});
