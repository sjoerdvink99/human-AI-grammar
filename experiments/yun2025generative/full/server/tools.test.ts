import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkReviews, chunkText, countByPeriod, kmeans } from './processing.ts';
import { mmrRepresentative, representativesByCluster, topK } from './vectorSearch.ts';
import { hashEmbed } from './embed.ts';

test('chunkText splits long text and keeps content', () => {
  const text = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} has some words in it.`).join('\n\n');
  const chunks = chunkText(text, 120);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.join(' ').includes('Paragraph 19'));
});

test('chunkReviews keeps rating and date per chunk', () => {
  const { chunks, metadata } = chunkReviews([{ id: 'r1', title: 'Crashes', text: 'App crashes on login. Support never answers.', rating: 1, date: '2026-03-04T00:00:00Z', author: 'a' }]);
  assert.equal(chunks.length, metadata.length);
  assert.equal(metadata[0].rating, 1);
  assert.equal(metadata[0].reviewId, 'r1');
});

test('kmeans separates two obvious groups', () => {
  const vs = [[0, 0], [0.1, 0], [0, 0.1], [10, 10], [10.1, 10], [10, 10.1]];
  const { labels, centroids } = kmeans(vs, 2);
  assert.equal(new Set(labels.slice(0, 3)).size, 1);
  assert.equal(new Set(labels.slice(3)).size, 1);
  assert.notEqual(labels[0], labels[3]);
  const reps = representativesByCluster(vs, labels, centroids, 2);
  assert.equal(reps[labels[0]].length, 2);
});

test('countByPeriod counts each review once per pain point and fills months', () => {
  const t = countByPeriod(
    [{ name: 'Crashes', description: '', clusters: [0], examples: [] }],
    [
      { reviewId: 'a', rating: 1, date: '2026-01-02', cluster: 0 },
      { reviewId: 'a', rating: 1, date: '2026-01-02', cluster: 0 },
      { reviewId: 'b', rating: 2, date: '2026-03-02', cluster: 0 },
      { reviewId: 'c', rating: 5, date: '2026-03-05', cluster: 1 },
    ],
    'month',
  );
  assert.deepEqual(t.periods, ['2026-01', '2026-02', '2026-03']);
  assert.equal(t.totals.Crashes, 2);
  assert.equal(t.rows[1].counts.Crashes, 0);
});

test('vector search ranks similar text first', () => {
  const items = ['login fails with password error', 'battery drains quickly', 'cannot log in password rejected'].map((text) => ({ text, vector: hashEmbed(text) }));
  const res = topK(items, hashEmbed('password login problem'), 2);
  assert.ok(res.every((r) => r.item.text.includes('password')));
  assert.equal(mmrRepresentative(items, 2).length, 2);
});

test('countByPeriod uses daily buckets for short spans', () => {
  const t = countByPeriod([{ name: 'X', description: '', clusters: [0], examples: [] }],
    [{ reviewId: 'a', rating: 1, date: '2026-01-02T10:00:00Z', cluster: 0 }, { reviewId: 'b', rating: 1, date: '2026-01-04T10:00:00Z', cluster: 0 }]);
  assert.equal(t.granularity, 'day');
  assert.deepEqual(t.periods, ['2026-01-02', '2026-01-03', '2026-01-04']);
});
