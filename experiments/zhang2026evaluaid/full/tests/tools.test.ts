import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosine, editSimilarity, splitSentences } from '../shared/similarity.ts';
import { parseRubric } from '../shared/rubricParse.ts';
import { chunkMaterials } from '../server/processes/feedback.ts';
import fs from 'node:fs';

test('cosine (tool_2 match)', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
});

test('editSimilarity (tool_1 evaluate → ai_similarity)', () => {
  assert.equal(editSimilarity('a b c d', 'a b c d'), 1);
  assert.equal(editSimilarity('a b c d', 'w x y z'), 0);
  assert.equal(editSimilarity('a b c d', 'a b c e'), 0.75);
});

test('splitSentences', () => {
  assert.deepEqual(splitSentences('One. Two? Three!\n\nFour'), ['One.', 'Two?', 'Three!', 'Four']);
});

test('parseRubric text + json', () => {
  const r = parseRubric(fs.readFileSync('samples/rubric.md', 'utf8'));
  assert.equal(r.criteria.length, 4);
  assert.equal(r.criteria[0].levels.length, 4);
  assert.equal(r.criteria[0].maxPoints, 4);
  const j = parseRubric(JSON.stringify({ title: 'T', criteria: [{ name: 'A', maxPoints: 3 }] }));
  assert.equal(j.criteria[0].id, 'c1');
  assert.throws(() => parseRubric('{"criteria":[]}'));
});

test('chunkMaterials', () => {
  const chunks = chunkMaterials([{ id: 'm', name: 'g', text: fs.readFileSync('samples/materials.md', 'utf8') }]);
  assert.ok(chunks.length >= 2);
});
