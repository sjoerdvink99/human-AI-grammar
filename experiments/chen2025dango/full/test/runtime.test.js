import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { executePython } from '../server/execute.js';
import { tableFromCsv } from '../public/js/csv.js';

const load = async (n) => tableFromCsv(n, await readFile(new URL(`../public/samples/${n}.csv`, import.meta.url), 'utf8'));

test('tool_4 executes wrangle code on copies and records lineage', async () => {
  const tables = [await load('orders'), await load('customers'), await load('products')];
  const before = JSON.stringify(tables);
  const code = `from wrangle import *
orders = load("orders")
customers = load("customers")
products = load("products")
orders = filter_rows(orders, "status", "==", "shipped")
save("orders", orders)
orders = fill_missing(orders, "quantity", 1)
save("orders", orders)
j = merge(orders, products, on=["product_id"], how="left")
save("j", j)
j = derive_column(j, "revenue", "{quantity} * {unit_price}")
save("j", j)
j2 = merge(j, customers, on=["customer_id"])
save("j2", j2)
names = split_column(j2, "full_name", " ", ["first", "last"])
save("names", names)
by_country = aggregate(names, ["country"], ["sum(revenue) as total", "count(*) as n"])
save("by_country", by_country)
by_country = sort_rows(by_country, ["total"], descending=True)
save("by_country", by_country)
p = pivot(names, ["country"], "category", "quantity")
save("p", p)
u = unpivot(products, ["product_id"], "field", "value")
save("u", u)
`;
  const res = await executePython(code, tables);
  assert.equal(res.error, null);
  assert.ok(res.ok);
  assert.equal(JSON.stringify(tables), before, 'inputs untouched');
  const final = res.tables.filter((t) => t.name === 'by_country').pop();
  assert.equal(final.version, 2);
  assert.deepEqual(final.columns, ['country', 'total', 'n']);
  assert.deepEqual(final.rows[0], ['UK', 1612.5, 4]);
  const ordersVersions = res.tables.filter((t) => t.name === 'orders').map((t) => t.version);
  assert.deepEqual(ordersVersions, [1, 2, 3]);
  const j2 = res.tables.find((t) => t.name === 'j2');
  assert.equal(j2.parents.length, 2);
});

test('tool_4 rejects imports and file access', async () => {
  const tables = [await load('orders')];
  for (const code of ['import os\nos.system("echo hi")', 'from wrangle import *\nopen("/etc/passwd")', 'from wrangle import *\nx = load("orders").__class__']) {
    const res = await executePython(code, tables);
    assert.equal(res.ok, false, code);
    assert.match(res.error, /not allowed/);
  }
});

test('tool_4 reports runtime errors with line numbers', async () => {
  const res = await executePython('from wrangle import *\no = load("orders")\nx = select_columns(o, ["nope"])', [await load('orders')]);
  assert.equal(res.ok, false);
  assert.match(res.error, /line 3/);
  assert.equal(res.tables.length, 1);
});
