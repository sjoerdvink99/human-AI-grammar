import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDataset } from '../server/dataset.js';
import { matchText, makeMatchContext, patternKey, parsePattern } from '../server/tools/match.js';
import { synthesizeCandidates, selectPatterns } from '../server/tools/synth.js';
import { trainRound, curate, addEvidence, reviewView } from '../server/pipeline.js';
import { reviseCodebook } from '../server/codebook.js';
import { emptyState } from '../server/state.js';
import { agglomerative, rankReviews, groupBySignature } from '../server/tools/cluster.js';
import { wordnetSynonyms } from '../server/tools/nlp.js';

const texts = parseDataset(fs.readFileSync('data/sample_reviews.csv', 'utf8'), 'x.csv');

function setup() {
  const s = emptyState();
  s.reviews = texts.map((t, i) => ({ id: `r${i + 1}`, text: t }));
  s.codebook.codes = [{ id: 'c1', name: 'Rude staff', color: '#000' }, { id: 'c2', name: 'Slow service', color: '#111' }];
  const label = (code, re, l = 1) => s.reviews.filter((r) => re.test(r.text)).forEach((r) => s.annotations.push({ reviewId: r.id, codeId: code, label: l }));
  label('c1', /rude|impolite|condescending|dismissive|annoyed/i);
  label('c2', /wait|took|slow|forever|ages/i);
  label('c1', /friendly|cheerful/i, -1);
  return s;
}

test('pattern parse/print round-trip and matching', () => {
  const key = '[wait]+*+(minute)';
  assert.equal(patternKey(parsePattern(key)), key);
  const ctx = makeMatchContext({});
  assert.ok(matchText(key, 'We waited 45 minutes for food', ctx).length);
  assert.ok(matchText('(rude)', 'The host was impolite', makeMatchContext({ rude: ['impolite'] })).length);
  assert.equal(matchText('(rude)', 'The host was impolite', makeMatchContext({ rude: [] })).length, 0);
});

test('wordnet synonyms', () => {
  assert.ok(wordnetSynonyms('rude').includes('impolite'));
});

test('synthesis, selection, training, recommendations', () => {
  const s = setup();
  const cands = synthesizeCandidates({ codeId: 'c1', reviews: s.reviews, annotations: s.annotations });
  assert.ok(cands.length > 0);
  const sel = selectPatterns({ codeId: 'c1', candidates: cands, reviews: s.reviews, annotations: s.annotations });
  assert.ok(sel.length > 0 && sel.length <= 5);
  trainRound(s, 'test');
  console.log('c1', s.model.prediction.c1.map((p) => p.key), 'c2', s.model.prediction.c2.map((p) => p.key));
  const v = reviewView(s);
  assert.ok(v.some((r) => r.spans.length));
});

test('curation, evidence, codebook revision', () => {
  const s = setup();
  trainRound(s, 'test');
  const k = s.model.prediction.c1[0].key;
  curate(s, { codeId: 'c1', key: k, op: 'remove' });
  assert.ok(!s.model.prediction.c1.some((p) => p.key === k));
  const r = s.reviews.find((x) => /bartender was impolite/.test(x.text));
  const start = r.text.indexOf('impolite');
  const c2 = addEvidence(s, { reviewId: r.id, codeId: 'c1', start, end: start + 8, polarity: 1 });
  assert.ok(c2.some((c) => c.evidence));
  reviseCodebook(s, { op: 'split', codeId: 'c2', newName: 'Long wait', movedKeys: [s.model.prediction.c2[0].key] });
  assert.equal(s.codebook.codes.length, 3);
  reviseCodebook(s, { op: 'merge', sourceId: s.codebook.codes[2].id, targetId: 'c2' });
  assert.equal(s.codebook.codes.length, 2);
  reviseCodebook(s, { op: 'delete', codeId: 'c2' });
  assert.ok(!s.annotations.some((a) => a.codeId === 'c2'));
});

test('clustering, signature groups, ranking', () => {
  const cl = agglomerative([[1, 0], [0.9, 0.1], [0, 1], [0.1, 0.9]], 2);
  assert.equal(cl.length, 2);
  assert.equal(groupBySignature([{ reviewId: 'a', keys: ['x'] }, { reviewId: 'b', keys: [] }]).length, 2);
  assert.deepEqual(rankReviews(['a', 'b', 'c'], new Map([['a', 0.1], ['b', 0.9], ['c', 0.5]]), 'positive'), ['b', 'c', 'a']);
  assert.deepEqual(rankReviews(['a', 'b', 'c'], new Map([['a', 0.1], ['b', 0.9], ['c', 0.5]]), 'uncertain')[0], 'c');
});
