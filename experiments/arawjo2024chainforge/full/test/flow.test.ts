import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPromptRequests, resolveTextFields, attachEvals, toResponseRecord, extractHistories, type Graph } from '../src/lib/flow';
import { templateVars, fillTemplate } from '../src/lib/template';
import { applySimpleRule } from '../src/lib/evaluate';

test('template vars and fill', () => {
  assert.deepEqual(templateVars('a {x} b {#m} {y} {x}'), ['x', 'y']);
  assert.equal(fillTemplate('{x}-{#m}', { x: '1' }, { m: '2' }), '1-2');
});

test('cartesian product of TextFields inputs', () => {
  const g: Graph = {
    nodes: [
      { id: 'a', type: 'textfields', data: { fields: ['A1', 'A2'] } },
      { id: 'b', type: 'textfields', data: { fields: ['B1', 'B2', 'B3'] } },
      { id: 'p', type: 'prompt', data: { template: '{a} {b}' } },
    ],
    edges: [{ source: 'a', target: 'p', targetHandle: 'a' }, { source: 'b', target: 'p', targetHandle: 'b' }],
  };
  assert.equal(buildPromptRequests(g, 'p').requests.length, 6);
});

test('nested templates are filled recursively', () => {
  const g: Graph = {
    nodes: [
      { id: 't', type: 'textfields', data: { fields: ['cats', 'dogs'] } },
      { id: 'i', type: 'textfields', data: { fields: ['Poem about {topic}', 'Joke about {topic}'] } },
      { id: 'p', type: 'prompt', data: { template: 'Task: {task}' } },
    ],
    edges: [{ source: 't', target: 'i', targetHandle: 'topic' }, { source: 'i', target: 'p', targetHandle: 'task' }],
  };
  assert.equal(resolveTextFields(g, 'i').length, 4);
  const { requests } = buildPromptRequests(g, 'p');
  assert.equal(requests.length, 4);
  assert.equal(requests[0].prompt, 'Task: Poem about cats');
  assert.equal(requests[0].vars.topic, 'cats');
});

test('table columns stay associated by row', () => {
  const g: Graph = {
    nodes: [
      { id: 'tab', type: 'tabular', data: { columns: ['q', 'c', 'Expected'], rows: [{ q: 'q1', c: 'c1', Expected: 'e1' }, { q: 'q2', c: 'c2', Expected: 'e2' }] } },
      { id: 'p', type: 'prompt', data: { template: '{q} / {c}' } },
    ],
    edges: [{ source: 'tab', target: 'p', targetHandle: 'q' }, { source: 'tab', target: 'p', targetHandle: 'c' }],
  };
  const { requests } = buildPromptRequests(g, 'p');
  assert.deepEqual(requests.map((r) => r.prompt), ['q1 / c1', 'q2 / c2']);
  assert.equal(requests[1].meta.Expected, 'e2');
  const rec = toResponseRecord(requests[1], { label: 'm', model: 'haiku' }, ['E2'], []);
  assert.equal(applySimpleRule({ op: 'equals', compareTo: 'variable', variable: 'Expected', value: '', caseSensitive: false, negate: false }, 'E2', rec), true);
});

test('chaining and chat histories', () => {
  const rec = toResponseRecord({ prompt: 'hi', vars: { x: '1' }, meta: {}, assoc: {}, history: [] }, { label: 'm', model: 'haiku' }, ['hello', 'hey'], []);
  const g: Graph = {
    nodes: [
      { id: 'up', type: 'prompt', data: { responses: [rec] } },
      { id: 'down', type: 'prompt', data: { template: 'Summarize: {text}' } },
      { id: 'chat', type: 'chat', data: { template: 'And then?' } },
    ],
    edges: [{ source: 'up', target: 'down', targetHandle: 'text' }, { source: 'up', target: 'chat', targetHandle: 'conversations' }],
  };
  const down = buildPromptRequests(g, 'down').requests;
  assert.equal(down.length, 2);
  assert.equal(down[0].vars.x, '1');
  assert.equal(down[0].meta['upstream LLM'], 'm');
  const chat = buildPromptRequests(g, 'chat').requests;
  assert.equal(chat.length, 2);
  assert.equal(chat[0].history.length, 2);
  assert.equal(chat[0].llm, 'm');
  assert.equal(extractHistories([rec])[1].history![1].content, 'hey');
  const ev = attachEvals([rec], 'len', new Map([[rec.id, [5, 3]]]));
  assert.deepEqual(ev[0].evals.len, [5, 3]);
});
