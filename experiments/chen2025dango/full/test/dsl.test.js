import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, checkScript, explainScript, OPERATIONS } from '../public/shared/dsl.js';
import { extractDiffs, composeHistory } from '../public/shared/diffs.js';
import { extractProvenance, selectTable } from '../public/shared/provenance.js';

const tables = [
  { name: 'orders', columns: ['order_id', 'customer_id', 'quantity'], rows: [[1, 'C1', 2]] },
  { name: 'customers', columns: ['customer_id', 'full_name', 'country'], rows: [['C1', 'Ada L', 'UK']] },
];

test('parses commands with positional, keyword and list args', () => {
  const { commands, errors } = parseScript('j = merge(orders, customers, on=["customer_id"], how="left")\n# c\n');
  assert.deepEqual(errors, []);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].op, 'merge');
  assert.equal(commands[0].kwargs.how.v, 'left');
});

test('tool_2 accepts a valid multi-table script', () => {
  const script = [
    'j = merge(orders, customers, on=["customer_id"], how="left")',
    'j = filter_rows(j, "country", "==", "UK")',
    'j = derive_column(j, "double", "{quantity} * 2")',
    'agg = aggregate(j, ["country"], ["sum(quantity) as total", "count(*) as n"])',
    'out = sort_rows(agg, ["total"], descending=true)',
  ].join('\n');
  const r = checkScript(script, tables);
  assert.deepEqual(r.errors, []);
  assert.ok(r.ok);
});

test('tool_2 reports unknown ops, tables, columns and bad args with line numbers', () => {
  const script = [
    'a = explode(orders)',
    'b = filter_rows(nope, "x", "==", 1)',
    'c = select_columns(orders, ["missing"])',
    'd = sort_rows(orders, "quantity")',
    'e = filter_rows(orders, "quantity", "~", 1)',
    'f = merge(orders, customers)',
    'g = sort_rows(orders ["x"])',
  ].join('\n');
  const r = checkScript(script, tables);
  assert.equal(r.ok, false);
  const lines = new Set(r.errors.map((e) => e.line));
  for (let i = 1; i <= 7; i++) assert.ok(lines.has(i), `line ${i} should have an error: ${JSON.stringify(r.errors)}`);
});

test('tool_2 tracks schemas through renames', () => {
  const r = checkScript('x = rename_column(orders, "quantity", "qty")\ny = select_columns(x, ["quantity"])', tables);
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /quantity/);
});

test('tool_3 explains every operation', () => {
  const samples = {
    select_columns: 'select_columns(orders, ["order_id"])', drop_columns: 'drop_columns(orders, ["order_id"])',
    rename_column: 'rename_column(orders, "quantity", "q")', reorder_columns: 'reorder_columns(orders, ["quantity"])',
    move_column: 'move_column(orders, "quantity", 0)', filter_rows: 'filter_rows(orders, "quantity", ">", 1)',
    sort_rows: 'sort_rows(orders, ["quantity"])', derive_column: 'derive_column(orders, "d", "{quantity} + 1")',
    replace_values: 'replace_values(orders, "customer_id", "C1", "C9")', fill_missing: 'fill_missing(orders, "quantity", 0)',
    cast_column: 'cast_column(orders, "quantity", "float")', drop_duplicates: 'drop_duplicates(orders)',
    drop_rows: 'drop_rows(orders, [0])', insert_row: 'insert_row(orders, [9, "C9", 1])', limit_rows: 'limit_rows(orders, 5)',
    split_column: 'split_column(customers, "full_name", " ", ["first", "last"])',
    combine_columns: 'combine_columns(customers, ["full_name", "country"], ", ", "label")',
    merge: 'merge(orders, customers, on=["customer_id"])', concat_rows: 'concat_rows([orders, customers])',
    aggregate: 'aggregate(orders, ["customer_id"], ["sum(quantity) as total"])',
    pivot: 'pivot(orders, ["customer_id"], "order_id", "quantity")', unpivot: 'unpivot(orders, ["order_id"], "field", "value")',
  };
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(OPERATIONS).sort());
  for (const [op, call] of Object.entries(samples)) {
    const script = `out = ${call}`;
    assert.ok(checkScript(script, tables).ok, `${op}: ${JSON.stringify(checkScript(script, tables).errors)}`);
    const { steps } = explainScript(script);
    assert.equal(steps.length, 1);
    assert.doesNotMatch(steps[0].text, /Unrecognized|Could not/, op);
  }
});

test('tool_1 extract compacts repeated edits and folds inserted rows', () => {
  const demo = [{ name: 'orders', columns: ['order_id', 'customer_id', 'quantity'], rows: [[1, 'C1', 5], [null, 'C2', null]] }];
  const events = [
    { kind: 'cell_edit', table: 'orders', row: 0, column: 'quantity', old_value: 2, new_value: 3 },
    { kind: 'cell_edit', table: 'orders', row: 0, column: 'quantity', old_value: 3, new_value: 5 },
    { kind: 'row_insert', table: 'orders', position: 1, values: { order_id: null, customer_id: null, quantity: null } },
    { kind: 'cell_edit', table: 'orders', row: 1, column: 'customer_id', old_value: null, new_value: 'C2' },
    { kind: 'cell_edit', table: 'orders', row: 0, column: 'order_id', old_value: 1, new_value: 1 },
  ];
  const diffs = extractDiffs(tables, demo, events);
  assert.equal(diffs.length, 2);
  assert.equal(diffs[0].old_value, 2);
  assert.equal(diffs[0].new_value, 5);
  assert.deepEqual(diffs[0].row_context, { order_id: 1, customer_id: 'C1', quantity: 5 });
  assert.equal(diffs[1].values.customer_id, 'C2');
});

test('tool_1 compose appends Q&A to chat history', () => {
  const h = composeHistory([{ role: 'user', text: 'hi' }], [{ question: 'Q?', answer: 'A' }]);
  assert.equal(h.length, 3);
  assert.equal(h[2].text, 'A');
});

test('tool_5 extracts lineage and selects tables', () => {
  const rt = [
    { id: 't1', name: 'orders', version: 1, op: 'load', parents: [], columns: ['a'], rows: [[1]] },
    { id: 't2', name: 'orders', version: 2, op: 'filter_rows', parents: ['t1'], columns: ['a'], rows: [] },
    { id: 't3', name: 'out', version: 1, op: 'merge', parents: ['t2', 't1'], columns: ['a'], rows: [] },
  ];
  const p = extractProvenance(rt);
  assert.equal(p.nodes.length, 3);
  assert.equal(p.edges.length, 3);
  assert.equal(p.nodes.find((n) => n.id === 't3').depth, 2);
  assert.ok(p.nodes.find((n) => n.id === 't3').isFinal);
  assert.equal(selectTable(rt, 't2').version, 2);
});
