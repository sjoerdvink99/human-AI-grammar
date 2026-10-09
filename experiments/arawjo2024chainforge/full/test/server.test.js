import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExtracted, buildScoringPrompt } from '../server/llm.js';
import { runJs, runPython } from '../server/execute.js';

test('parseExtracted accepts plain numbers only', () => {
  assert.equal(parseExtracted(' 42 '), 42);
  assert.equal(parseExtracted('1,024'), 1024);
  assert.equal(parseExtracted('-3.5'), -3.5);
  assert.equal(parseExtracted('The answer is 42'), null);
});

test('scoring prompt contains criteria and response', () => {
  const p = buildScoringPrompt('Rate 1-5', 'hello');
  assert.match(p, /Rate 1-5/);
  assert.match(p, /hello/);
});

const items = [{ text: 'abc', prompt: 'p', vars: { x: '1' }, meta: {}, llm: 'haiku' }, { text: 'hello', prompt: 'p', vars: {}, meta: {}, llm: 'haiku' }];

test('runJs evaluates each response', () => {
  const r = runJs('function evaluate(r){ return r.text.length }', items);
  assert.deepEqual(r.map((x) => x.value), [3, 5]);
  const b = runJs('function evaluate(r){ return r.text.includes("h") }', items);
  assert.deepEqual(b.map((x) => x.value), [0, 1]);
  const bad = runJs('function evaluate(r){ return "x" }', items);
  assert.equal(bad[0].value, null);
});

test('runPython evaluates each response', async () => {
  const r = await runPython('def evaluate(response):\n    return len(response.text)', items);
  assert.deepEqual(r.map((x) => x.value), [3, 5]);
});
