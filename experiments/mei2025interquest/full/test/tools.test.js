import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { binaryEntropy, scoreCandidates, selectTarget } from '../server/tools/uncertainty.js';
import { Store, selectAdoptable, jaccard } from '../server/tools/store.js';
import { decodeBingUrl, bestPassage, composeResultsTable, cleanTitle } from '../server/tools/browser.js';
import { validateInterests, validateQuestion, keepKnownIds, validateKnowledgeList } from '../server/schemas.js';
import { mergeUpdates } from '../server/processes/p34_questions.js';
import { toInitialPreferences } from '../server/processes/p1_initialize.js';

test('tool_2: entropy peaks at 0.5 and selects the most uncertain candidate', () => {
  assert.ok(Math.abs(binaryEntropy(0.5) - 1) < 1e-9);
  assert.ok(binaryEntropy(0.95) < 0.3);
  const knowledge = [{ id: 'a', confidence: 0.95 }, { id: 'b', confidence: 0.55 }, { id: 'c', confidence: 0.9 }];
  const cands = [{ knowledgeId: 'a', applicability: 0.9 }, { knowledgeId: 'b', applicability: 0.5 }, { knowledgeId: 'c', applicability: 0.6 }, { knowledgeId: 'zzz', applicability: 0.5 }];
  const scores = scoreCandidates(cands, knowledge);
  assert.equal(scores.length, 3);
  assert.equal(selectTarget(cands, scores).knowledgeId, 'b');
  assert.equal(selectTarget([], []), null);
});

test('tool_3: store persists, versions knowledge, composes histories', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sx-')), 'store.json');
  const s = new Store(file);
  s.composeSeedHistories([{ item: 'Laptop', question: 'q', selected: ['Price'] }], ['Buying']);
  s.commitKnowledge([{ content: 'wants price', scope: 'purchases', confidence: 1.4 }], 'init');
  assert.equal(s.userKnowledge[0].confidence, 1);
  s.commitKnowledge([...s.userKnowledge, { content: 'x', scope: 'y', confidence: 0.2 }], 'add');
  const reloaded = new Store(file);
  assert.equal(reloaded.userKnowledge.length, 2);
  assert.equal(reloaded.knowledgeVersion, 2);
  assert.equal(reloaded.taskHistories.length, 1);
  reloaded.addTaskHistory({ query: 'q2', searchTask: {}, inferredInterests: [], results: null, feedback: {} });
  assert.equal(new Store(file).taskHistories.length, 2);
});

test('tool_3 select: overlap criterion', () => {
  const existing = [{ content: 'wants to see price first', scope: 'all purchases' }];
  const proposals = [
    { content: 'prefers lightweight portable items', scope: 'electronics and travel gear', supportingTaskIds: ['t1', 't2'] },
    { content: 'cares about reviews', scope: 'purchases', supportingTaskIds: ['t1'] },
    { content: 'wants to see price first', scope: 'all purchases', supportingTaskIds: ['t1', 't2'] },
    { content: 'likes quiet places', scope: 'hotels', supportingTaskIds: ['t1', 't2'] },
  ];
  const { adopted, evaluated } = selectAdoptable(proposals, [0.8, 0.9, 0.9, 0.4], ['t1', 't2'], existing);
  assert.deepEqual(adopted.map((p) => p.content), ['prefers lightweight portable items']);
  assert.equal(evaluated.length, 4);
  assert.ok(jaccard('a price b', 'price') > 0);
});

test('tool_1: bing url decoding, passage ranking, table composition', () => {
  const enc = Buffer.from('https://example.com/x').toString('base64url');
  assert.equal(decodeBingUrl(`https://www.bing.com/ck/a?!&&u=a1${enc}&ntb=1`), 'https://example.com/x');
  const blocks = ['This laptop weighs 1.1 kg and is very portable overall.', 'Battery life lasts 14 hours in our battery test.', 'Unrelated marketing text without anything.'];
  assert.match(bestPassage(blocks, 'Battery life'), /14 hours/);
  assert.equal(bestPassage(blocks, 'Keyboard'), '');
  const t = composeResultsTable([{ item: 'A', url: 'https://a.com', facts: { Price: '$1' } }], ['Price', 'Weight']);
  assert.deepEqual(t.columns, ['Item', 'Price', 'Weight', 'Source']);
  assert.equal(t.rows[0].Weight, '');
  assert.equal(cleanTitle('Best Laptops 2026 | PCMag'), 'Best Laptops 2026');
});

test('validators enforce representation constraints', () => {
  assert.deepEqual(validateInterests(['Price', 'price', 'Weight.', 'Battery']), ['Price', 'Weight', 'Battery']);
  assert.throws(() => validateInterests(['a', 'a']));
  assert.throws(() => validateQuestion({ question: 'q?', explanation: 'e', options: ['x', 'x', ' '] }));
  assert.deepEqual(keepKnownIds([{ knowledgeId: 'a' }, { knowledgeId: 'a' }, { knowledgeId: 'b' }], ['a']), [{ knowledgeId: 'a' }]);
  assert.equal(validateKnowledgeList([{ content: ' ', scope: 'x', confidence: 0.5 }, { content: 'c', scope: 's', confidence: 2 }]).length, 1);
});

test('model_1 modify merge keeps ids and appends new preferences', () => {
  const k = [{ id: 'p1', content: 'a', scope: 'b', confidence: 0.5, origin: 'onboarding' }, { id: 'p2', content: 'c', scope: 'd', confidence: 0.5 }];
  const out = mergeUpdates(k, [{ id: 'p1', content: 'a2', scope: 'b2', confidence: 0.9, change: 'x' }, { id: 'new', content: 'n', scope: 's', confidence: 0.7 }], 'clarified');
  assert.equal(out.length, 3);
  assert.equal(out[0].content, 'a2');
  assert.equal(out[0].origin, 'onboarding');
  assert.equal(out[2].content, 'n');
});

test('process 1: survey answers become initial_preferences', () => {
  const prefs = toInitialPreferences({ laptop: { selected: ['Price', 'Bogus'], other: '' }, hotel: { selected: [], other: '' } });
  assert.equal(prefs.length, 1);
  assert.deepEqual(prefs[0].selected, ['Price']);
});

test('tool_3: knowledge lock serializes read-modify-write', async () => {
  const s = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sx-')), 'store.json'));
  const order = [];
  const slow = s.withKnowledgeLock(async () => { await new Promise((r) => setTimeout(r, 30)); order.push('a'); });
  const fast = s.withKnowledgeLock(async () => { order.push('b'); });
  const failing = s.withKnowledgeLock(async () => { throw new Error('x'); });
  await Promise.all([slow, fast, failing.catch(() => {})]);
  await s.withKnowledgeLock(async () => order.push('c'));
  assert.deepEqual(order, ['a', 'b', 'c']);
});
