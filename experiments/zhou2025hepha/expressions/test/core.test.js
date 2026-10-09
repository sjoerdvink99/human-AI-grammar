import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRules, formatRules, learnRules, applyRules, simplifyConds } from '../server/rules.js';
import { evaluateRules, predicateImportance } from '../server/evaluate.js';
import { recommendImages } from '../server/recommend.js';
import { validateValue, buildExtractPrompt } from '../server/extract.js';
import { parseJsonReply } from '../server/model.js';

const predicates = [
  { name: 'num_red', type: 'count' },
  { name: 'has_circle', type: 'boolean' },
  { name: 'color', type: 'category', options: ['red', 'green'] },
];

test('rule DSL round-trips and validates', () => {
  const text = 'IF num_red >= 1 AND has_circle = true THEN stop\n# IF color = green THEN go\nELSE other';
  const rules = parseRules(text, { classes: ['stop', 'go', 'other'], predicates: predicates.map((p) => p.name) });
  assert.equal(rules.length, 3);
  assert.equal(rules[1].enabled, false);
  assert.equal(formatRules(rules), text);
  assert.throws(() => parseRules('IF nope = 1 THEN stop', { predicates: ['num_red'] }), /unknown predicate/);
  assert.throws(() => parseRules('IF num_red = 1 THEN cat', { classes: ['stop'] }), /unknown class/);
  assert.throws(() => parseRules('WHEN x THEN y'), /line 1/);
});

test('learner separates labeled examples and rules apply first-match', () => {
  const features = {
    a: { num_red: 2, has_circle: true, color: 'red' },
    b: { num_red: 0, has_circle: true, color: 'green' },
    c: { num_red: 1, has_circle: false, color: 'red' },
    d: { num_red: 0, has_circle: false, color: 'green' },
  };
  const labels = { a: 'stop', b: 'go', c: 'other', d: 'go' };
  const rules = learnRules(labels, features, predicates);
  const auto = applyRules(rules, features);
  for (const [id, y] of Object.entries(labels)) assert.equal(auto[id].label, y);
});

test('simplifyConds merges thresholds', () => {
  const c = simplifyConds([{ pred: 'x', op: '>=', value: 1 }, { pred: 'x', op: '>=', value: 3 }, { pred: 'x', op: '<', value: 5 }]);
  assert.deepEqual(c, [{ pred: 'x', op: '>=', value: 3 }, { pred: 'x', op: '<', value: 5 }]);
});

test('evaluation, importance and recommendations', () => {
  const rules = parseRules('IF num_red >= 1 THEN stop\nIF color = green THEN go');
  const hf = { h1: { num_red: 1, has_circle: true, color: 'red' }, h2: { num_red: 0, has_circle: false, color: 'green' }, h3: { num_red: 0, has_circle: false, color: 'red' } };
  const hl = { h1: 'stop', h2: 'go', h3: 'stop' };
  const ev = evaluateRules(rules, hf, hl);
  assert.equal(ev.overall.coverage, 2 / 3);
  assert.equal(ev.overall.accuracy, 2 / 3);
  assert.equal(ev.perRule[0].precision, 1);
  const imp = predicateImportance(rules, predicates, hf, hl);
  assert.ok(imp.find((x) => x.predicate === 'num_red').usedInRules === 1);
  const images = [{ id: 'p1' }, { id: 'p2' }];
  const pf = { p1: { num_red: 0, has_circle: false, color: 'red' }, p2: { num_red: 3, has_circle: true, color: 'red' } };
  const auto = applyRules(rules, pf);
  const rec = recommendImages({ images, features: pf, manualLabels: {}, rules, autoLabels: auto, ruleAccuracy: ev, predicates });
  assert.equal(rec[0].imageId, 'p1'); // uncovered image first
});

test('extraction output validation', () => {
  assert.deepEqual(validateValue({ type: 'boolean' }, 'yes'), { ok: true, value: true });
  assert.deepEqual(validateValue({ type: 'count' }, '2'), { ok: true, value: 2 });
  assert.equal(validateValue({ type: 'count' }, 'many').ok, false);
  assert.deepEqual(validateValue({ type: 'category', options: ['Red', 'green'] }, 'red'), { ok: true, value: 'Red' });
  assert.equal(validateValue({ type: 'category', options: ['red'] }, 'blue').ok, false);
  assert.match(buildExtractPrompt(predicates, {}, ['p1.png']), /num_red/);
  assert.deepEqual(parseJsonReply('Here:\n```json\n{"results": []}\n```'), { results: [] });
});
