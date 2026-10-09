import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addSuggestedNode, applyParameter, composeDataflow, evaluateTaskSchema, extractParameters, translateOutputView } from '../server/orchestrator';
import { addEdge, executionPlan } from '../src/graph';
import { executeNode, runPython } from '../server/executor';
import type { CandidateFlow, Dataflow } from '../src/types';

test('P1 tool_1 evaluate: missing required fields make the schema incomplete', () => {
  const check = evaluateTaskSchema(
    { objective: 'x', study_area: '', spatial_unit: '', time_range: '', datasets: ['buildings'], analyses: [], visualizations: ['map'] },
    ['buildings.csv'],
  );
  assert.equal(check.status, 'incomplete');
  assert.deepEqual(check.missing, ['study_area', 'analyses']);
  assert.equal(check.problems.length, 0);
});

test('P1 tool_1 compose: rejected intermediate nodes are bridged', () => {
  const cand: CandidateFlow = {
    nodes: [
      { key: 'a', type: 'data_loading', label: 'A', subtask: 'load' },
      { key: 'b', type: 'data_transformation', label: 'B', subtask: 'filter' },
      { key: 'c', type: 'vis_vega', label: 'C', subtask: 'chart' },
    ],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  };
  const flow = composeDataflow(cand, ['a', 'c']);
  assert.equal(flow.nodes.length, 2);
  assert.deepEqual(flow.edges.map((e) => [e.source, e.target]), [['n1', 'n2']]);
  assert.equal(flow.nodes[1].subtask, 'chart');
});

test('graph: cycles are refused and plans are topological', () => {
  const f: Dataflow = { nodes: ['n1', 'n2', 'n3'].map((id) => ({ id, type: 'computation', label: id, subtask: '', logic: '', position: { x: 0, y: 0 } })), edges: [] };
  addEdge(f, 'n1', 'n2');
  addEdge(f, 'n2', 'n3');
  addEdge(f, 'n3', 'n1');
  assert.equal(f.edges.length, 2);
  assert.deepEqual(executionPlan(f, 'n3'), ['n1', 'n2', 'n3']);
});

test('P4 tool_1 compose: suggestion is added and connected', () => {
  const f: Dataflow = { nodes: [{ id: 'n1', type: 'data_loading', label: 'L', subtask: '', logic: '', position: { x: 40, y: 40 } }], edges: [] };
  const { dataflow, nodeId } = addSuggestedNode(f, { type: 'vis_map', label: 'M', subtask: 's', connect_from: ['n1'], rationale: '' });
  assert.equal(nodeId, 'n2');
  assert.equal(dataflow.edges[0].source, 'n1');
  assert.equal(f.nodes.length, 1, 'input dataflow is not mutated');
});

test('P9 tool_1 extract / modify parameters', () => {
  const code = 'df = input\nmin_h = 50  # @param {"min": 0, "max": 300, "step": 10}\nboro = "Bronx"  # @param {"options": ["Bronx", "Queens"]}\nflag = True  # @param\nexpr = 3 * 4  # @param\noutput = df\n';
  const ps = extractParameters(code);
  assert.deepEqual(ps.map((p) => [p.name, p.kind, p.value]), [['min_h', 'number', 50], ['boro', 'string', 'Bronx'], ['flag', 'boolean', true]]);
  assert.equal(ps[0].max, 300);
  const next = applyParameter(code, 'boro', 'Queens');
  assert.match(next, /boro = "Queens"  # @param \{"options"/);
  assert.equal(next.split('\n').length, code.split('\n').length);
  assert.match(applyParameter(code, 'min_h', 120), /min_h = 120  # @param/);
});

test('P10 tool_1 translate: focus → Vega-Lite view', () => {
  const t = { columns: ['lat', 'lon', 'kind', 'h'], dtypes: { lat: 'float64', lon: 'float64', kind: 'object', h: 'int64' }, rows: [{ lat: 1, lon: 2, kind: 'a', h: 3 }], total_rows: 1 };
  assert.equal((translateOutputView(t, { column: 'h', view: 'distribution' }) as any).mark, 'bar');
  assert.ok((translateOutputView(t, { column: 'kind', view: 'map' }) as any).encoding.latitude);
});

test('tool_2 execute: python node with inputs, errors and vis binding', async () => {
  const ok = await runPython('output = load_data("buildings.csv").head(3)', []);
  assert.equal(ok.table?.total_rows, 3);
  const bad = await runPython('x = 1', []);
  assert.match(bad.error ?? '', /output/);
  const flow: Dataflow = {
    nodes: [
      { id: 'n1', type: 'data_loading', label: 'L', subtask: '', logic: 'output = load_data("buildings.csv")', position: { x: 0, y: 0 } },
      { id: 'n2', type: 'computation', label: 'C', subtask: '', logic: 'output = input.groupby("borough", as_index=False)["height_m"].mean()', position: { x: 0, y: 0 } },
      { id: 'n3', type: 'vis_vega', label: 'V', subtask: '', logic: '{"mark":"bar","encoding":{"x":{"field":"borough"},"y":{"field":"height_m","type":"quantitative"}}}', position: { x: 0, y: 0 } },
    ],
    edges: [{ id: 'a', source: 'n1', target: 'n2' }, { id: 'b', source: 'n2', target: 'n3' }],
  };
  const res = await executeNode(flow, 'n3');
  assert.ok(res.n2.ok, res.n2.error);
  assert.equal(res.n2.output?.total_rows, 4);
  assert.equal((res.n3.rendered_spec as any).data.values.length, 4);
});
