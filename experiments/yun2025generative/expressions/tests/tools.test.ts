// Tests for the deterministic tool steps (no model calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashVector, cosine, kmeans, topK } from '../server/lib/vector.ts';
import { chunkPage } from '../server/space/store.ts';
import { layoutBoard } from '../server/space/board.ts';
import { decomposeReviews, countByMonth } from '../server/reviews/pipeline.ts';
import { cleanReviews, parseCsv } from '../server/reviews/fetch.ts';

test('hashVector: similar texts are closer than unrelated texts', () => {
  const a = hashVector('the app crashes when uploading photos');
  const b = hashVector('crashes while uploading a photo');
  const c = hashVector('pricing is too expensive');
  assert.ok(cosine(a, b) > cosine(a, c));
});

test('kmeans separates two obvious groups (tool_3 assign)', () => {
  const texts = ['crash on launch', 'app crashes constantly', 'crash after update', 'price too high', 'too expensive price', 'subscription price'];
  const { labels } = kmeans(texts.map(hashVector), 2);
  assert.equal(labels[0], labels[1]);
  assert.equal(labels[3], labels[4]);
  assert.notEqual(labels[0], labels[3]);
});

test('topK returns best match first (tool_1 match)', () => {
  const vs = ['release train tuesday', 'checkout outage database', 'onboarding laptop'].map(hashVector);
  assert.equal(topK(hashVector('database outage'), vs, 1)[0].index, 1);
});

test('chunkPage splits long pages into passages', () => {
  const body = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(70)).join('\n\n');
  const chunks = chunkPage({ id: 'p', title: 'T', body, updatedAt: '' });
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((c) => c.pageId === 'p'));
});

test('layoutBoard places every note inside its topic frame (tool_2 translate)', () => {
  const notes = ['A', 'A', 'A', 'B'].map((topic, i) => ({ id: String(i), topic, text: 'x', pageIds: [] }));
  const b = layoutBoard(notes, 'sum', ['A', 'B']);
  assert.equal(b.notes.length, 4);
  for (const n of b.notes) {
    const g = b.groups.find((g) => g.topic === n.topic)!;
    assert.ok(n.x >= g.x && n.y >= g.y && n.x < g.x + g.w && n.y < g.y + g.h);
  }
});

test('parseCsv handles quotes and newlines', () => {
  assert.deepEqual(parseCsv('a,b\n"x, ""y""",2\n'), [['a', 'b'], ['x, "y"', '2']]);
});

test('decompose + countByMonth count distinct reviews per month (tool_3)', () => {
  const reviews = cleanReviews([
    { id: 'r1', date: '2026-01-05', rating: 1, title: '', text: 'It crashes all the time on my phone. Also sync never works at all.' },
    { id: 'r2', date: '2026-02-05', rating: 2, title: '', text: 'It crashes when I open the calendar view every single day.' },
    { id: 'bad', date: 'not a date', text: 'dropped' },
  ]);
  assert.equal(reviews.length, 2);
  const { chunks, meta } = decomposeReviews(reviews);
  assert.equal(chunks.length, 3);
  const labels = chunks.map((c) => (/sync/.test(c.text) ? 1 : 0));
  const counts = countByMonth(
    [
      { cluster: 0, label: 'Crashes', description: '', representativeQuotes: [], chunkCount: 2 },
      { cluster: 1, label: 'Sync', description: '', representativeQuotes: [], chunkCount: 1 },
    ],
    labels,
    meta,
  );
  assert.deepEqual(counts.months, ['2026-01', '2026-02']);
  const crash = counts.rows.find((r) => r.label === 'Crashes')!;
  assert.deepEqual(crash.byMonth, [1, 1]);
  assert.equal(crash.avgRating, 1.5);
});
