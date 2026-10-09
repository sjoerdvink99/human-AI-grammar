import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initItems, selectNextStatement, composeRegeneration, applyRevision,
  acceptStatement, gatherAccepted, wordDiff,
} from '../public/tools.js';
import { parseJsonFromText } from '../src/model.js';

const items = () => initItems(['a', 'b', 'c'], ['ra', 'rb', 'rc']);

test('tool select picks first unaccepted statement', () => {
  let it = items();
  assert.equal(selectNextStatement(it), 0);
  it[0] = acceptStatement(it[0]);
  assert.equal(selectNextStatement(it), 1);
  it = it.map(acceptStatement);
  assert.equal(selectNextStatement(it), -1);
});

test('tool compose builds history_2 and regeneration prompt, validates inputs', () => {
  const [item] = items();
  assert.throws(() => composeRegeneration(item, 0, 'x'));
  assert.throws(() => composeRegeneration(item, 3, '  '));
  const { history, regenerationPrompt } = composeRegeneration(item, 3, 'more numbers');
  assert.equal(history[0].rating, 3);
  assert.equal(item.history[0].rating, null, 'earlier version not mutated');
  assert.match(regenerationPrompt, /3 out of 5/);
  assert.match(regenerationPrompt, /more numbers/);
});

test('model modify loop keeps earlier versions', () => {
  const [item] = items();
  const { history } = composeRegeneration(item, 2, 'shorter');
  const next = applyRevision(item, history, { statement: 'a2', rationale: 'ra2' });
  assert.equal(next.statement, 'a2');
  assert.equal(next.history.length, 2);
  assert.equal(next.history[0].statement, 'a');
  assert.equal(next.history[1].version, 2);
});

test('gather accepted statements', () => {
  const it = items();
  it[2] = acceptStatement(it[2]);
  assert.deepEqual(gatherAccepted(it), ['c']);
});

test('word diff marks additions and deletions', () => {
  const { left, right } = wordDiff('a b c', 'a x c');
  assert.ok(left.some((t) => t.k === 'del' && t.t === 'b'));
  assert.ok(right.some((t) => t.k === 'add' && t.t === 'x'));
});

test('parse JSON from fenced model text', () => {
  assert.deepEqual(parseJsonFromText('here\n```json\n{"a":1}\n```'), { a: 1 });
});
