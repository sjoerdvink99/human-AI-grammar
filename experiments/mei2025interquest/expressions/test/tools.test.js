import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entropy, scoreCandidates, selectMaxEntropy } from '../server/tools/entropy.js';
import { extractItems, composeResultsTable, buildQueries } from '../server/tools/web.js';
import { selectConfident, mergeKnowledge, applyKnowledgeUpdate, composeInitialHistories } from '../server/tools/memory.js';
import { normalizeQuestion } from '../server/questions.js';

test('entropy: uniform over 2 = 1 bit, certain = 0, unnormalised ok', () => {
  assert.equal(entropy([0.5, 0.5]), 1);
  assert.equal(entropy([1, 0]), 0);
  assert.ok(Math.abs(entropy([2, 2, 2, 2]) - 2) < 1e-9);
});

test('tool_2 select picks the highest-entropy candidate', () => {
  const c = [{ options: [{ probability: 0.9 }, { probability: 0.1 }] }, { options: [{ probability: 0.5 }, { probability: 0.5 }] }];
  const scores = scoreCandidates(c);
  assert.equal(selectMaxEntropy(c, scores).index, 1);
});

test('tool_1 builds short queries', () => {
  assert.deepEqual(buildQueries({ query: 'q', keywords: ['a', 'b'], itemType: 'shoe' }, ['grip']), ['a', 'shoe grip']);
});

test('tool_1 extract + compose builds a table with criterion and interest columns', () => {
  const html = `<html><head><title>Trail Shoe X</title><script type="application/ld+json">{"@type":"Product","name":"Trail Shoe X","offers":{"price":"129.00","priceCurrency":"USD"},"aggregateRating":{"ratingValue":4.6}}</script></head>
  <body><p>This shoe is built for durability with a reinforced toe cap and lasts for many miles.</p><p>The upper uses recycled materials from ocean plastic.</p></body></html>`;
  const items = extractItems([{ url: 'https://www.shop.com/x', title: 't', snippet: '', html }], ['durability'], ['recycled materials']);
  assert.equal(items[0].title, 'Trail Shoe X');
  assert.equal(items[0].price, 'USD 129.00');
  assert.equal(items[0].rating, '4.6');
  assert.equal(items[0].site, 'shop.com');
  assert.match(items[0].matches.durability, /durability/);
  assert.match(items[0].matches['recycled materials'], /recycled/);
  const table = composeResultsTable(items, ['durability'], ['recycled materials']);
  assert.deepEqual(table.columns.map((c) => c.kind), ['fixed', 'fixed', 'fixed', 'fixed', 'criterion', 'interest']);
  assert.equal(table.rows[0].evidence, 2);
});

test('tool_3 select/compose adopts only confident, non-duplicate proposals', () => {
  const proposals = [{ statement: 'Likes blue', topic: 'style' }, { statement: 'Hates red', topic: 'style' }, { statement: 'Cares about durability', topic: 'quality' }];
  const adopted = selectConfident(proposals, [{ index: 0, confidence: 0.9 }, { index: 1, confidence: 0.5 }, { index: 2, confidence: 0.8 }, { index: 9, confidence: 1 }]);
  assert.equal(adopted.length, 2);
  const { knowledge, added } = mergeKnowledge([{ id: 'k1', statement: 'Cares about durability.', topic: 'quality', confidence: 0.8, source: 'onboarding' }], adopted);
  assert.equal(added.length, 1);
  assert.equal(knowledge.length, 2);
});

test('applyKnowledgeUpdate ignores unknown ids and records a diff', () => {
  const k = [{ id: 'k1', statement: 'A', topic: 'other', confidence: 0.5, source: 'onboarding' }];
  const r = applyKnowledgeUpdate(k, { updated: [{ id: 'k1', statement: 'A2', topic: 'other', confidence: 0.9 }, { id: 'zzz', statement: 'x', topic: 'other', confidence: 1 }], removed: ['nope'], added: [{ statement: 'B', topic: 'budget', confidence: 0.7 }] }, 'clarification');
  assert.deepEqual(r.diff.changed, ['k1']);
  assert.equal(r.diff.removed.length, 0);
  assert.equal(r.knowledge.length, 2);
});

test('composeInitialHistories groups preferences per survey question', () => {
  const h = composeInitialHistories([
    { questionId: 'a', question: 'Q a', topic: 'budget', value: 'x' },
    { questionId: 'a', question: 'Q a', topic: 'budget', value: 'y' },
    { questionId: 'b', question: 'Q b', topic: 'style', value: 'z' },
  ]);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0].interests, ['x', 'y']);
});

test('normalizeQuestion enforces options per format', () => {
  assert.deepEqual(normalizeQuestion({ text: 'Do you?', format: 'yes_no', options: [] }).options, ['Yes', 'No']);
  assert.equal(normalizeQuestion({ text: 'Which one?', format: 'single_choice', options: ['a'] }).format, 'open');
});

test('tool_1 parses Brave results and rebuilds target URLs from breadcrumbs', async () => {
  const { parseBraveResults } = await import('../server/tools/web.js');
  const html = `<div class="snippet" data-type="web"><a href="/go/v1/abc"><div class="title">Jacket</div></a><div class="snippet-url">https://shop.com › products › rain-jacket</div><div class="content">Waterproof.</div></div>
  <div class="snippet" data-type="web"><a href="/go/v1/def"><div class="title">Review</div></a><div class="snippet-url">https://mag.com › cycling kit › clothing</div></div>`;
  const r = parseBraveResults(html);
  assert.equal(r[0].url, 'https://shop.com/products/rain-jacket');
  assert.equal(r[0].fetchable, true);
  assert.equal(r[1].url, 'https://search.brave.com/go/v1/def');
  assert.equal(r[1].site, 'mag.com');
});
