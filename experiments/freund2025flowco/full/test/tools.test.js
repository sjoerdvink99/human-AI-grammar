// Tests for the deterministic tool steps: tool_2 (graph-editing tools) and tool_1 (execution environment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SYSX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-test-'));
const S = await import('../server/state.js');
const { applyEditCalls } = await import('../server/graphTools.js');
const { executeGraph, profileDataset } = await import('../server/executor.js');
const { selectOffending } = await import('../server/pipeline.js');

function setup() {
  S.state.graph = {
    nodes: [S.newNode({ id: 'n1', label: 'Load', kind: 'load' }), S.newNode({ id: 'n2', label: 'Total', kind: 'analyze' })],
    edges: [{ from: 'n1', to: 'n2' }],
  };
  for (const n of S.state.graph.nodes) { n.requirement = 'r'; n.stale = false; }
}

test('tool_2 applies add/update/link calls with refs and marks stale nodes', () => {
  setup();
  const applied = applyEditCalls([
    { op: 'add_node', ref: 'new1', label: 'Plot', kind: 'plot', inputs: ['n2'] },
    { op: 'update_node', id: 'n2', change: 'sum units instead' },
  ]);
  assert.equal(applied.length, 2);
  assert.equal(S.state.graph.nodes.length, 3);
  assert.ok(S.state.graph.edges.some(e => e.from === 'n2' && e.to === 'n3'));
  assert.equal(S.getNode('n2').stale, true);
  assert.match(S.getNode('n2').changeNote, /sum units/);
});

test('tool_2 rolls back on invalid calls and cycles', () => {
  setup();
  const before = JSON.stringify(S.state.graph);
  assert.throws(() => applyEditCalls([{ op: 'remove_node', id: 'n9' }]), /unknown node/);
  assert.throws(() => applyEditCalls([{ op: 'add_edge', from: 'n2', to: 'n1' }]), /cycle/);
  assert.equal(JSON.stringify(S.state.graph), before);
});

test('tool_1 executes in dependency order, validates output types, and select finds the offending node', async () => {
  setup();
  const csv = path.join(S.DATA_DIR, 't.csv');
  fs.writeFileSync(csv, 'a,b\n1,2\n3,4\n');
  S.state.dataset = { name: 't.csv', path: csv, profile: await profileDataset(csv) };
  const [n1, n2] = S.state.graph.nodes;
  n1.code = 'def node_n1(data_path):\n    return pd.read_csv(data_path)';
  n1.outputType = { kind: 'DataFrame', spec: '', columns: ['a', 'b'] };
  n2.code = 'def node_n2(load):\n    return int(load["a"].sum())';
  n2.outputType = { kind: 'str', spec: 'wrong on purpose', columns: [] };
  let res = await executeGraph();
  assert.equal(res.n1.status, 'ok');
  assert.equal(res.n2.status, 'error');
  assert.equal(res.n2.stage, 'type');
  assert.equal(selectOffending(res).node.id, 'n2');
  n2.outputType.kind = 'int';
  res = await executeGraph();
  assert.equal(res.n2.summary.value, 4);
  n1.code = 'def node_n1(data_path:\n    pass';
  res = await executeGraph();
  assert.equal(res.n1.stage, 'syntax');
  assert.equal(res.n2.status, 'blocked');
});
