import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locateSpans, cosineSimilarity, matchToBaseline, retrievePassages } from '../src/tools.js';
import { aiSimilarity, renderHighlightedEssay, renderEvidenceMap, renderGradingCanvas } from '../public/tool1.js';

const essay = 'First, attendance improves.  Absences dropped by 15 percent.\nIn conclusion, adopt it.';

test('locateSpans keeps verbatim quotes and drops invented ones', () => {
  const spans = locateSpans(essay, [
    { considerationId: 'C1.1', quote: 'In conclusion, adopt it.', stance: 'meets' },
    { considerationId: 'C2.1', quote: 'absences dropped  by 15 percent', stance: 'meets' },
    { considerationId: 'C2.2', quote: 'This sentence is not in the essay', stance: 'misses' },
  ]);
  assert.equal(spans.length, 2);
  assert.equal(spans[0].quote, 'Absences dropped by 15 percent');
  assert.equal(essay.slice(spans[1].start, spans[1].end), 'In conclusion, adopt it.');
});

test('cosine similarity and match', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  const m = matchToBaseline([1, 1], [{ essayId: 'a', vector: [1, 1] }, { essayId: 'b', vector: [1, 0] }]);
  assert.equal(m[0].similarity.toFixed(3), '1.000');
  assert.ok(m[1].similarity < 1);
});

test('retrievePassages ranks relevant material first', () => {
  const mats = [
    { id: 'm1', title: 'Claims', text: 'A strong claim is arguable and stated in the introduction of the essay.\n\nAnother paragraph about thesis statements and arguable positions.' },
    { id: 'm2', title: 'Commas', text: 'Commas separate items in a list and follow introductory phrases in sentences.' },
  ];
  const r = retrievePassages('the claim is not arguable', mats, 2);
  assert.equal(r[0].materialId, 'm1');
});

test('aiSimilarity: 1 for unchanged, lower for edits', () => {
  const a = 'Your claim is clear and you support it with data.';
  assert.equal(aiSimilarity(a, a), 1);
  const edited = aiSimilarity(a, 'Great claim! Next time add a source for your data.');
  assert.ok(edited > 0 && edited < 0.6);
  assert.equal(aiSimilarity(a, ''), 0);
});

test('renderers escape text and mark spans', () => {
  const text = 'A <b> claim. More text.';
  const html = renderHighlightedEssay({
    text, spans: [{ considerationId: 'C1.1', start: 0, end: 12, stance: 'meets', note: '' }],
    considerations: [{ id: 'C1.1', criterionId: 'C1', text: 'x' }], rubric: { criteria: [{ id: 'C1' }] },
    activeConsiderationId: 'C1.1',
  });
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(html.includes('ev-active'));
  assert.ok(renderEvidenceMap({ text, spans: [], considerations: [{ id: 'C1.1', criterionId: 'C1', text: 'x' }], rubric: { criteria: [] } }).startsWith('<svg'));
  const canvas = renderGradingCanvas({ essays: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], similarityScores: [{ essayId: 'a', similarity: 1 }, { essayId: 'b', similarity: 0.8 }], baselineId: 'a', currentId: 'b' });
  assert.ok(canvas.includes('baseline'));
});
