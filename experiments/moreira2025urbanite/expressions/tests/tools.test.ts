import { describe, expect, it } from 'vitest';
import { addNode, appendHistory, applyParams, composeAccepted, evaluateSchema, extractParams, restoreRevision, sanitizeFlow, snapshot } from '../shared/tool1';
import { checkCode, executeFlow } from '../server/executor';
import type { Dataflow, Table } from '../shared/types';

const sales: Table = { name: 'sales.csv', columns: ['region', 'units'], rows: [{ region: 'N', units: 2 }, { region: 'S', units: 5 }, { region: 'N', units: 3 }] };
const code = `const PARAMS = { "min": 3 };\nfunction run(inputs, params) { return inputs[0].filter(r => r.units >= params.min); }`;
const flow: Dataflow = sanitizeFlow({
  nodes: [
    { id: 'src', kind: 'source', title: 'sales', dataset: 'sales.csv', subtask: 'Load' },
    { id: 'f', kind: 'transform', title: 'filter', subtask: 'keep big', code },
    { id: 'g', kind: 'transform', title: 'sum', subtask: 'sum', code: 'const PARAMS = {};\nfunction run(i){ return [{ total: i[0].reduce((a,r)=>a+r.units,0) }]; }' },
  ],
  edges: [{ source: 'src', target: 'f' }, { source: 'f', target: 'g' }],
});

describe('tool_1', () => {
  it('evaluates schemas against datasets', () => {
    const info = [{ name: 'sales.csv', columns: ['region', 'units'], sample: [], rowCount: 3 }];
    expect(evaluateSchema({ inputs: [{ dataset: 'sales.csv', columns: ['units'] }], output: { description: 'x', columns: ['a'] }, operations: ['sum'], constraints: [] }, info).verdict).toBe('pass');
    expect(evaluateSchema({ inputs: [{ dataset: 'sales.csv', columns: ['price'] }], output: { description: 'x', columns: ['a'] }, operations: ['sum'], constraints: [] }, info).verdict).toBe('warn');
    expect(evaluateSchema({ inputs: [{ dataset: 'other.csv', columns: [] }], output: { description: 'x', columns: [] }, operations: [], constraints: [] }, info).verdict).toBe('fail');
  });
  it('composes accepted nodes, bypassing rejected ones', () => {
    const out = composeAccepted(flow, new Set(['src', 'g']));
    expect(out.nodes.map((n) => n.id)).toEqual(['src', 'g']);
    expect(out.edges).toEqual([{ source: 'src', target: 'g' }]);
  });
  it('adds a selected candidate node', () => {
    const out = addNode(flow, { title: 'x', subtask: 's', code, parentIds: ['f'], rationale: '' });
    expect(out.nodes).toHaveLength(4);
    expect(out.edges.at(-1)!.source).toBe('f');
  });
  it('extracts and applies parameters', () => {
    expect(extractParams(code)).toEqual({ min: 3 });
    expect(extractParams(`const PARAMS = { min: 3, col: 'units', };\nfunction run(){}`)).toEqual({ min: 3, col: 'units' });
    const next = applyParams(code, { min: 5 });
    expect(extractParams(next)).toEqual({ min: 5 });
  });
  it('keeps a history tree and restores revisions', () => {
    const a = snapshot(flow, null, 'a');
    let h = appendHistory({ snapshots: [], headId: null }, a);
    h = appendHistory(h, snapshot({ nodes: [], edges: [] }, a.id, 'b'));
    const r = restoreRevision(h, a.id)!;
    expect(r.history.headId).toBe(a.id);
    expect(r.dataflow.nodes).toHaveLength(3);
  });
  it('rejects cyclic generated flows', () => {
    expect(() => sanitizeFlow({ nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }] })).toThrow();
  });
});

describe('tool_2', () => {
  it('executes a node and its upstream', () => {
    const r = executeFlow(flow, [sales], 'g');
    expect(r.g.ok).toBe(true);
    expect(r.g.table!.rows).toEqual([{ total: 8 }]);
  });
  it('reports errors and validates code', () => {
    const bad = { ...flow, nodes: flow.nodes.map((n) => (n.id === 'f' ? { ...n, code: 'function run(){ return 1 }' } : n)) };
    const r = executeFlow(bad, [sales]);
    expect(r.f.ok).toBe(false);
    expect(r.g.error).toMatch(/Upstream/);
    expect(checkCode('function run(){}')).toBeNull();
    expect(checkCode('const x = ;')).not.toBeNull();
  });
  it('times out infinite loops', () => {
    const loop = { ...flow, nodes: flow.nodes.map((n) => (n.id === 'f' ? { ...n, code: 'function run(){ while(true){} }' } : n)) };
    expect(executeFlow(loop, [sales], 'f').f.error).toMatch(/timed out/i);
  });
});
