import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tokenize, contiguousRuns } from '../lib/text.js';
import { composeRecommendations, validateRationales, validatePredictions, EMBEDDING_DIMS } from '../lib/pipeline.js';
import { composeQuestions } from '../lib/feedback.js';
import { createApp } from '../server.js';

const codebook = [
  { id: 'a', name: 'A', definition: 'a', example: 'a' },
  { id: 'b', name: 'B', definition: 'b', example: 'b' },
];

test('tokenize keeps text and indexes words', () => {
  const { pieces, words } = tokenize("Rent's up, again.");
  assert.deepEqual(words, ["Rent's", 'up', 'again']);
  assert.equal(pieces.map((p) => p.t).join(''), "Rent's up, again.");
});

test('rationale validation drops unknown themes and out-of-range indices', () => {
  const r = validateRationales({ rationales: [{ themeId: 'a', indices: [3, 1, 1, 99, -1] }, { themeId: 'zzz', indices: [0] }] }, codebook, 5);
  assert.deepEqual(r, [{ themeId: 'a', indices: [1, 3] }, { themeId: 'b', indices: [] }]);
});

test('themes without rationale are never recommended; recommendations sorted by confidence', () => {
  const rationales = [{ themeId: 'a', indices: [0] }, { themeId: 'b', indices: [1] }];
  const { theme_predictions, confidence_scores } = validatePredictions(
    { predictions: [{ themeId: 'a', applies: true, confidence: 0.6 }, { themeId: 'b', applies: true, confidence: 1.7 }] }, codebook, rationales);
  const recs = composeRecommendations(codebook, rationales, theme_predictions, confidence_scores);
  assert.deepEqual(recs.map((r) => [r.themeId, r.confidence]), [['b', 1], ['a', 0.6]]);
  const none = validatePredictions({ predictions: [{ themeId: 'a', applies: true, confidence: 0.9 }] }, codebook, [{ themeId: 'a', indices: [] }, { themeId: 'b', indices: [] }]);
  assert.equal(none.theme_predictions[0].applies, false);
});

test('at most five questions, one per contiguous phrase', () => {
  assert.deepEqual(contiguousRuns([5, 1, 2, 7]), [[1, 2], [5], [7]]);
  const words = 'a b c d e f g h i j k l'.split(' ');
  const qs = composeQuestions({ name: 'X', rationale: [0, 2, 4, 6, 8, 10] }, words);
  assert.equal(qs.length, 5);
  assert.match(qs[0].question, /"a" related to the theme "X"/);
});

test('end-to-end flow with a stubbed model', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sysx-'));
  copyFileSync('data/codebook.json', join(dir, 'codebook.json'));
  copyFileSync('data/snippets.json', join(dir, 'snippets.json'));
  const calls = [];
  const callModel = async ({ role, prompt }) => {
    calls.push({ role, prompt });
    if (role.startsWith('model_1')) return { vectors: [[0.1, 0.2, 0, 0, 0, 0, 0, 0]] };
    if (role === 'model_2 extract') return { rationales: [{ themeId: 'housing', indices: [11, 12, 13, 14, 16] }, { themeId: 'health', indices: [22, 23] }] };
    return { predictions: [{ themeId: 'housing', applies: true, confidence: 0.9 }, { themeId: 'health', applies: true, confidence: 0.7 }, { themeId: 'civic', applies: true, confidence: 0.99 }] };
  };
  const server = createApp({ callModel, dataDir: dir, statePath: join(dir, 'state.json') }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
  try {
    const init = await get('/api/init');
    assert.equal(init.codebook.length, 9);
    // P1
    const c = await post('/api/assign', { snippetId: 's01', themeId: 'economy', checked: true });
    assert.deepEqual(c.human, ['economy']);
    // P2
    const code = await get('/api/code?id=economy');
    assert.ok(code.code_definition && code.code_example);
    // P3
    const recs = await get('/api/recommendations?snippetId=s01');
    assert.deepEqual(recs.recommendations.map((r) => r.themeId), ['housing', 'health']); // civic has no rationale
    assert.equal(recs.embeddings.vectors.length, tokenize(init.snippets[0].text).words.length);
    assert.equal(recs.embeddings.vectors[0].length, EMBEDDING_DIMS.length);
    assert.ok(!calls[0].prompt.includes('Housing'), 'model_1 prompt is built from the snippet only');
    await get('/api/recommendations?snippetId=s01');
    assert.equal(calls.length, 3, 'cached');
    // P4 + P5
    const ap = await post('/api/decision', { snippetId: 's01', themeId: 'housing', decision: 'approve' });
    assert.deepEqual(ap.coding.accepted, ['housing']);
    // P4 + P8
    const rj = await post('/api/decision', { snippetId: 's01', themeId: 'health', decision: 'reject' });
    assert.equal(rj.questions.length, 1);
    const ans = await post('/api/feedback/answers', { snippetId: 's01', themeId: 'health', answers: ['no'] });
    assert.equal(ans.items[0].answer, 'no');
    // P7
    const fb = await post('/api/feedback/rationale', { snippetId: 's01', themeId: 'housing', corrected: [11, 12, 13, 14, 15, 16] });
    assert.deepEqual(fb.added, [15]);
    // P9
    const miss = await post('/api/feedback/missed', { snippetId: 's01', themeId: 'economy', indices: [3, 4, 5] });
    assert.equal(miss.type, 'missed_theme');
    const bad = await post('/api/feedback/missed', { snippetId: 's01', themeId: 'housing', indices: [1] });
    assert.ok(bad.error);
    assert.equal((await get('/api/feedback')).length, 3);
  } finally {
    server.close();
  }
});
