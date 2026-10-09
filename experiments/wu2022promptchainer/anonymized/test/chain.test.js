import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractVariables, applyPorts, composePrompt, split, join, filter, toQuery, format, topoOrder, downstreamOf, executeChain } from '../server/chain.js';
import { executeQuery } from '../server/countries.js';
import { TEMPLATES } from '../server/templates.js';

test('extract variables (r4 -> r5)', () => {
  assert.deepEqual(extractVariables('Hi {{name}}, {{ topic }} and {{name}}').vars, ['name', 'topic']);
});
test('applyPorts drops links to removed variables (r3_1 -> r3_2)', () => {
  const c = { nodes: [{ id: 'a', type: 'input' }, { id: 'b', type: 'llm', config: { prompt: '{{x}}' } }], edges: [{ from: 'a', to: 'b', port: 'y' }, { from: 'a', to: 'b', port: 'x' }] };
  applyPorts(c, 'b');
  assert.deepEqual(c.edges.map((e) => e.port), ['x']);
  assert.deepEqual(c.nodes[1].inputs, ['x']);
});
test('compose prompt (r4 + r6 -> r7)', () => {
  assert.equal(composePrompt('A {{a}} B {{b}}', { a: 'x', b: ['p', 'q'] }), 'A x B 1. p\n2. q');
});
test('split / join / filter / format', () => {
  assert.deepEqual(split('1. one\n- two\n\nthree'), ['one', 'two', 'three']);
  assert.deepEqual(split('Japan, Brazil and the Netherlands', 'comma'), ['Japan', 'Brazil', 'the Netherlands']);
  assert.deepEqual(split('Hi there. How are you? Fine!', 'sentence'), ['Hi there.', 'How are you?', 'Fine!']);
  assert.equal(join(['a', 'b'], { separator: '\\n', template: '{{index}}) {{item}}' }), '1) a\n2) b');
  assert.deepEqual(filter(['a', 'b', 'c'], ['ok', 'no', 'ok'], { keep: 'ok' }), ['a', 'c']);
  assert.equal(filter('joke', 'unsafe', { keep: 'safe', fallback: 'nope' }), 'nope');
  assert.equal(format('x\n\n\n\ny', { template: '# T\n\n{{text}}', wordCount: true }), '# T\n\nx\n\ny\n\n(4 words)');
});
test('translate + execute against country DB (r26* -> r27 -> r28*)', () => {
  const q = toQuery(['Japan', 'the Netherlands', 'Atlantis']);
  assert.deepEqual(q, { op: 'lookup', names: ['Japan', 'the Netherlands', 'Atlantis'] });
  const r = executeQuery(q);
  assert.equal(r[0].capital, 'Tokyo');
  assert.equal(r[1].capital, 'Amsterdam');
  assert.equal(r[2].found, false);
});
test('all templates are acyclic and fully connected', () => {
  for (const t of TEMPLATES) {
    topoOrder(t.chain);
    for (const n of t.chain.nodes) {
      const ports = n.type === 'llm' ? extractVariables(n.config.prompt).vars : [];
      for (const p of ports) assert.ok(t.chain.edges.some((e) => e.to === n.id && e.port === p), `${t.id}:${n.id}.${p}`);
    }
  }
});
test('execute a tool-only chain with an override and cache (process 5)', async () => {
  const chain = {
    nodes: [{ id: 'in', type: 'input' }, { id: 's', type: 'split', config: { by: 'comma' } }, { id: 'q', type: 'toQuery' }, { id: 'api', type: 'api' }, { id: 'j', type: 'join', config: { template: '{{capital}}', separator: ',' } }, { id: 'out', type: 'output' }],
    edges: [{ from: 'in', to: 's', port: 'text' }, { from: 's', to: 'q', port: 'items' }, { from: 'q', to: 'api', port: 'query' }, { from: 'api', to: 'j', port: 'items' }, { from: 'j', to: 'out', port: 'value' }],
  };
  const run = { chain, input: 'France, Japan', nodes: {} };
  await executeChain(run, {});
  assert.equal(run.final, 'Paris,Tokyo');
  assert.deepEqual([...downstreamOf(chain, 's')].sort(), ['api', 'j', 'out', 'q']);
  const run2 = { chain, input: 'France, Japan', nodes: {} };
  await executeChain(run2, { overrides: { s: ['Kenya'] }, cached: { in: 'France, Japan' } });
  assert.equal(run2.final, 'Nairobi');
  assert.equal(run2.nodes.in.status, 'cached');
  assert.equal(run2.nodes.s.status, 'edited');
});
test('human select pauses execution until a value is provided', async () => {
  const chain = { nodes: [{ id: 'in', type: 'input' }, { id: 's', type: 'split', config: {} }, { id: 'pick', type: 'humanSelect' }, { id: 'out', type: 'output' }], edges: [{ from: 'in', to: 's', port: 'text' }, { from: 's', to: 'pick', port: 'options' }, { from: 'pick', to: 'out', port: 'value' }] };
  const run = { chain, input: 'a\nb', nodes: {} };
  await executeChain(run, { awaitSelection: async (_id, opts) => opts[1] });
  assert.equal(run.final, 'b');
});
test('failures block downstream nodes', async () => {
  const chain = { nodes: [{ id: 'in', type: 'input' }, { id: 'api', type: 'api' }, { id: 'out', type: 'output' }], edges: [{ from: 'in', to: 'api', port: 'query' }, { from: 'api', to: 'out', port: 'value' }] };
  const run = { chain, input: 'not a record', nodes: {} };
  await executeChain(run, {});
  assert.equal(run.status, 'error');
  assert.equal(run.nodes.api.status, 'error');
  assert.equal(run.nodes.out.status, 'blocked');
});
