import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignAcceptedTheme, composeMissedThemeFeedback, composeQuestions, composeRationaleFeedback,
  composeRecommendations, extractCode, missedThemes, validateAssignments, validateRationales,
} from '../server/logic.js';
import { recommendThemes, EMBEDDING_DIMENSIONS } from '../server/pipeline.js';
import { parseJsonFromText } from '../server/model.js';

const codebook = { themes: [
  { name: 'Isolation', definition: 'loneliness', example: 'alone' },
  { name: 'Autonomy', definition: 'control', example: 'my schedule' },
] };
const snippet = { id: 's1', text: 'I work alone all day. I set my own hours.' };

test('P2 extractCode', () => {
  assert.deepEqual(extractCode(codebook, 'Autonomy'), { code_definition: 'control', code_example: 'my schedule' });
  assert.throws(() => extractCode(codebook, 'Nope'));
});

test('rationales must be verbatim substrings', () => {
  assert.deepEqual(validateRationales(snippet.text, ['"I work alone all day."', 'invented text', 'I set my own hours', 'I set my own hours']),
    ['I work alone all day.', 'I set my own hours']);
});

test('assignments restricted to codebook, confidence clamped', () => {
  const r = validateAssignments(codebook, ['a', 'b', 'c'], [
    { index: 0, theme: 'isolation', confidence: 1.4 }, { index: 1, theme: 'Made up', confidence: 0.9 },
  ]);
  assert.deepEqual(r, { theme_predictions: ['Isolation', null, null], confidence_scores: [1, 0, 0] });
});

test('P3 compose groups by theme and sorts by confidence', () => {
  const recs = composeRecommendations(['a', 'b', 'c'], ['Isolation', 'Autonomy', 'Isolation'], [0.4, 0.8, 0.6]);
  assert.equal(recs[0].theme, 'Autonomy');
  assert.deepEqual(recs[1], { id: 'rec_isolation', theme: 'Isolation', confidence: 0.6, rationales: ['a', 'c'] });
});

test('P5 assign and P8 questions', () => {
  const rec = { theme: 'Isolation', confidence: 0.7 };
  assert.equal(assignAcceptedTheme(rec, 'accept'), 'Isolation');
  assert.equal(assignAcceptedTheme(rec, 'reject'), null);
  assert.equal(composeQuestions(rec, 'accept').length, 3);
  assert.match(composeQuestions(rec, 'reject')[0], /Isolation/);
});

test('P7 and P9 feedback records validate spans', () => {
  const fb = composeRationaleFeedback({ snippet, recommendation: { theme: 'Isolation' }, visible_rationale: 'x', corrected_rationale: 'alone all day' });
  assert.equal(fb.corrected_rationale, 'alone all day');
  assert.throws(() => composeMissedThemeFeedback({ snippet, missed_theme: 'Autonomy', missed_theme_rationale: 'nope' }));
  assert.deepEqual(missedThemes(['Isolation', 'Autonomy'], [{ theme: 'Isolation' }]), ['Autonomy']);
});

test('parseJsonFromText handles fences', () => {
  assert.deepEqual(parseJsonFromText('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('P3 pipeline with mocked models', async () => {
  const calls = [];
  const mock = async ({ role, prompt }) => {
    calls.push(role);
    if (prompt.includes('Encode')) return { embedding: EMBEDDING_DIMENSIONS.map(() => 0.5) };
    if (prompt.includes('Extract')) return { rationales: ['I work alone all day.', 'fabricated'] };
    return { assignments: [{ index: 0, theme: 'Isolation', confidence: 0.9 }] };
  };
  const out = await recommendThemes(snippet, codebook, mock);
  assert.deepEqual(calls, ['model_1', 'model_2', 'model_2']);
  assert.equal(out.embeddings.length, EMBEDDING_DIMENSIONS.length);
  assert.deepEqual(out.recommendations, [{ id: 'rec_isolation', theme: 'Isolation', confidence: 0.9, rationales: ['I work alone all day.'] }]);
});
