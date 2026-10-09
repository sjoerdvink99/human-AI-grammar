import test from 'node:test';
import assert from 'node:assert/strict';
import { translateGraphToPrompt, composeGraph, syncGraphAfterCodeEdit, diffLines, extractChanges, topoOrder, matchesToHighlights } from '../shared/tools.js';

const g = () => ({
  nodes: [
    { id: 'a', text: 'Load data', origin: 'user', status: 'synced', codeRanges: [] },
    { id: 'b', text: 'Plot sales', origin: 'user', status: 'synced', codeRanges: [] },
  ],
  edges: [{ from: 'a', to: 'b' }],
});

test('translate lists steps in topological order with dependencies', () => {
  const graph = g();
  graph.nodes.reverse();
  const p = translateGraphToPrompt('Analyze', graph, { name: 'x.csv', columns: ['c1'], sample: 'c1\n1' });
  assert.match(p, /1\. Load data\n2\. Plot sales \(uses the result of step 1\)/);
  assert.deepEqual(topoOrder(graph), ['a', 'b']);
});

test('compose attaches ranges and inserts model steps between neighbours', () => {
  const out = composeGraph(g(), [
    { nodeId: 'a', startLine: 1, endLine: 2 },
    { nodeId: null, description: 'Drop missing values', startLine: 3, endLine: 3 },
    { nodeId: 'b', startLine: 4, endLine: 6 },
  ], 6);
  assert.deepEqual(out.nodes[0].codeRanges, [{ start: 1, end: 2 }]);
  const m = out.nodes.find((n) => n.origin === 'model');
  assert.equal(m.text, 'Drop missing values');
  assert.ok(out.edges.some((e) => e.from === 'a' && e.to === m.id));
  assert.ok(out.edges.some((e) => e.from === m.id && e.to === 'b'));
});

test('diffLines finds additions and deletions', () => {
  const ops = diffLines('a\nb\nc', 'a\nx\nc');
  assert.deepEqual(ops.map((o) => o.type), ['same', 'del', 'add', 'same']);
});

test('sync after code edit remaps ranges, marks edited steps, adds hand-written steps', () => {
  const graph = g();
  graph.nodes[0].codeRanges = [{ start: 1, end: 2 }];
  graph.nodes[1].codeRanges = [{ start: 3, end: 4 }];
  const oldCode = 'import pandas\ndf = load()\nplot(df)\nshow()';
  const newCode = '# hi\nimport pandas\ndf = load()\nprint(df.head())\nplot(df, color=1)\nshow()';
  const out = syncGraphAfterCodeEdit(graph, oldCode, newCode);
  const a = out.nodes.find((n) => n.id === 'a');
  const b = out.nodes.find((n) => n.id === 'b');
  assert.deepEqual(a.codeRanges, [{ start: 2, end: 3 }]);
  assert.equal(b.status, 'code-edited');
  assert.ok(out.nodes.filter((n) => n.origin === 'code').length >= 1);
});

test('extractChanges reports step and code differences', () => {
  const base = g();
  const cur = g();
  cur.nodes[1].text = 'Plot sales per region';
  cur.nodes.push({ id: 'c', text: 'Summarize', origin: 'user', status: 'pending', codeRanges: [] });
  const ch = extractChanges(base, 'x\ny', cur, 'x\nz');
  assert.ok(ch.some((c) => c.kind === 'step' && c.change === 'modified' && c.id === 'b'));
  assert.ok(ch.some((c) => c.kind === 'step' && c.change === 'added' && c.id === 'c'));
  assert.ok(ch.some((c) => c.kind === 'code' && c.change === 'added' && c.text === 'z'));
});

test('matchesToHighlights maps lines to match index', () => {
  const m = matchesToHighlights([{ startLine: 2, endLine: 3 }, { startLine: 3, endLine: 5 }], 4);
  assert.deepEqual([...m.entries()], [[2, 0], [3, 0], [4, 1]]);
});
