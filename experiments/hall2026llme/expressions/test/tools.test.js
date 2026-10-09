import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectNextStatement, composeAcceptedStatements, composeProfileComparison, wordDiff } from '../public/tools.js';
import { composeRegenerationPrompt, validateStatements, validateStatement, validateProfile } from '../server/tools.js';
import { extractJson } from '../server/model.js';

test('tool select picks first pending statement', () => {
  assert.equal(selectNextStatement([{ status: 'accepted' }, { status: 'pending' }]), 1);
  assert.equal(selectNextStatement([{ status: 'accepted' }]), -1);
});

test('tool compose accepted statements dedupes and appends', () => {
  assert.deepEqual(composeAcceptedStatements(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(composeAcceptedStatements(['a'], 'a'), ['a']);
});

test('tool compose regeneration prompt annotates history', () => {
  const { regenerationPrompt, history } = composeRegenerationPrompt({
    statement: 'Led X', rationale: 'R', rating: 2, revisionFeedback: 'more metrics',
    history: { versions: [{ text: 'Led X', rationale: 'R' }] },
  });
  assert.match(regenerationPrompt, /2\/5/);
  assert.match(regenerationPrompt, /more metrics/);
  assert.equal(history.versions.length, 1);
  assert.equal(history.versions[0].rating, 2);
});

test('word diff and comparison', () => {
  const ops = wordDiff('I build data tools', 'I build reliable data pipelines');
  assert.deepEqual(ops.filter((o) => o.type === 'ins').map((o) => o.word), ['reliable', 'pipelines']);
  const { stats, html } = composeProfileComparison('I build data tools', 'I build reliable data pipelines');
  assert.equal(stats.removed, 1);
  assert.equal(stats.added, 2);
  assert.match(html, /<svg/);
});

test('validation of model outputs', () => {
  assert.equal(validateStatements({ statements: [{ statement: 'A', rationale: 'B' }, { statement: '', rationale: 'x' }] }).length, 1);
  assert.throws(() => validateStatements({ statements: [] }));
  assert.throws(() => validateStatement({ statement: '' }));
  assert.throws(() => validateProfile('short'));
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});
