// Run with LLM_PROVIDER=mock (npm test). Walks every process through its model steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../server/steps.js';
import { parseJson } from '../server/llm.js';

const r1 = { nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ source: 'a', target: 'b', label: 'causes' }] };

test('P1–P3: map → key points → passages → article, alternative article', async () => {
  const r3 = await S.extractKeyPoints({ r1, r2: 'Some document.' });
  assert.ok(r3.length >= 1);
  const r4 = await S.generatePassages({ r1, r3 });
  assert.equal(r4.length, r3.length);
  const r5 = await S.composeArticle({ r1, r3, passages: r4 });
  assert.equal(typeof r5, 'string');
  const r7 = await S.generateAltPassages({ r1, r3, r6: 'for kids' });
  assert.equal(r7.length, r3.length);
});

test('P5: outline → sections → translation (one per section)', async () => {
  const r10 = await S.generateOutline({ r9: 'topic' });
  const r11 = await S.generateSections({ r9: 'topic', r10 });
  const r12 = await S.translatePassages({ r11, targetLanguage: 'French' });
  assert.equal(r11.length, r10.length); assert.equal(r12.length, r11.length);
});

test('P6: ideas → developed ideas', async () => {
  const r14 = await S.generateIdeas({ r13: 'problem' });
  const r15 = await S.developIdeas({ r14 });
  assert.equal(r15.length, r14.length);
});

test('P7: explain → extract → evaluate → modify', async () => {
  const r16 = 'function add(a,b){return a+b}';
  const r18 = await S.explainCode({ r16, r17: ['add numbers'] });
  const r19 = await S.extractUnmet({ r16, r18, r17: ['add numbers'] });
  const r20 = await S.critiqueCode({ r16, r18, r19 });
  const r16_2 = await S.reviseCode({ r16, r20 });
  assert.notEqual(r16_2, r16);
});

test('P8/P9: labels come from fixed sets', async () => {
  const r22 = await S.classifyMove({ r21: 'text' });
  assert.ok(S.MOVES.includes(r22));
  assert.ok((await S.suggestContinuations({ r21: 'text', r22 })).length >= 2);
  const r25 = await S.classifyGenre({ r21: 'text' });
  assert.ok(S.GENRES.includes(r25));
  assert.ok((await S.suggestTitles({ r21: 'text', r25 })).length >= 2);
  await assert.rejects(S.suggestContinuations({ r21: 'text', r22: 'poem' }), /not one of/);
});

test('input validation and JSON parsing', async () => {
  await assert.rejects(S.extractKeyPoints({ r1: { nodes: [], edges: [] }, r2: 'x' }), /Invalid input/);
  assert.deepEqual(parseJson('Sure:\n```json\n{"a":1}\n```'), { a: 1 });
});
