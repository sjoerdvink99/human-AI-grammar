import { describe, expect, it } from 'vitest';
import { evaluateSpec } from '../src/lib/tools.ts';
import { composeSubgraph, insertStep } from '../src/lib/graph.ts';
import { applyParams, extractParams } from '../src/lib/params.ts';
import { composeVersionTree, extractHistory, restoreVersion } from '../src/lib/versions.ts';
import { executePipeline, executeSql } from '../server/sql.ts';

const spec = { objective: 'x', dataset_columns: ['a', 'b'], referenced_columns: ['a'], operations: ['sum'], expected_output: 't', open_questions: [] };

describe('tool_1 evaluate (P1)', () => {
  it('ready / incomplete / inconsistent', () => {
    expect(evaluateSpec(spec).value).toBe('ready');
    expect(evaluateSpec({ ...spec, open_questions: ['?'] }).value).toBe('incomplete');
    expect(evaluateSpec({ ...spec, referenced_columns: ['zz'] }).value).toBe('inconsistent');
  });
});

describe('tool_1 compose (P1, P4) and versions (P12)', () => {
  const r5 = { nodes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }], columns: [] };
  it('rewires around removed nodes', () => {
    const g = composeSubgraph(r5, ['a', 'c']);
    expect(g.nodes.map((n) => n.id)).toEqual(['a', 'c']);
    expect(g.edges).toEqual([{ from: 'a', to: 'c' }]);
    expect(g.history).toHaveLength(1);
  });
  it('inserts, extracts history, restores', () => {
    const g1 = composeSubgraph(r5, ['a', 'b', 'c']);
    const { graph: g2, nodeId } = insertStep(g1, { title: 'Filter outliers', instruction: 'i', depends_on: ['a', 'nope'], rationale: '' });
    expect(nodeId).toBe('filter_outliers');
    expect(g2.edges).toContainEqual({ from: 'a', to: 'filter_outliers' });
    const tree = composeVersionTree(extractHistory(g2), g2.version);
    expect(tree.links).toEqual([{ from: g1.version, to: g2.version }]);
    const g3 = restoreVersion(g2, { versionId: g1.version });
    expect(g3.nodes).toHaveLength(3);
    expect(g3.history).toHaveLength(3);
  });
});

describe('tool_1 extract/modify params (P9)', () => {
  it('round-trips literals and ignores comments/identifiers', () => {
    const sql = "-- top 5\nSELECT \"col 1\", x2 FROM data WHERE region = 'North' AND units > 10 LIMIT 5";
    const ps = extractParams(sql);
    expect(ps.map((p) => p.value)).toEqual(['North', '10', '5']);
    const out = applyParams(sql, ps.map((p) => (p.value === 'North' ? { ...p, value: "O'Brien" } : p.value === '10' ? { ...p, value: '20' } : p)));
    expect(out).toContain("region = 'O''Brien' AND units > 20 LIMIT 5");
    expect(ps.map((p) => p.name)).toEqual(['region =', 'units >', 'LIMIT']);
  });
  it('skips format strings and arithmetic, handles IN and BETWEEN', () => {
    const sql = "SELECT strftime('%Y', d) || '-Q' || ((CAST(strftime('%m', d) AS INTEGER) + 2) / 3), ROUND(x, 2) FROM data WHERE product IN ('A', 'B') AND units BETWEEN 5 AND 10";
    expect(extractParams(sql).map((p) => `${p.name}=${p.value}`)).toEqual(['product IN=A', 'product IN #2=B', 'units BETWEEN=5', 'units BETWEEN (upper)=10']);
  });
});

describe('tool_2 execute (P2, P10)', () => {
  const ds = { name: 't', columns: ['g', 'v'], rows: [['a', '1'], ['a', '2'], ['b', '5']] };
  it('runs a query on table data', async () => {
    const r = await executeSql('SELECT g, SUM(v) AS s FROM data GROUP BY g ORDER BY g', ds);
    expect(r.rows).toEqual([['a', 3], ['b', 5]]);
  });
  it('runs a pipeline of views', async () => {
    const r = await executePipeline([{ id: 'agg', sql: 'SELECT g, SUM(v) s FROM data GROUP BY g' }, { id: 'top', sql: 'SELECT * FROM agg WHERE s > 4' }], [{ from: 'agg', to: 'top' }], ds);
    expect(r.outputNode).toBe('top');
    expect(r.output.rows).toEqual([['b', 5]]);
  });
});
