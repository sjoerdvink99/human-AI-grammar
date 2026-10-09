import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRules, formatClause, covers, compileFacts, clauseSignature } from '../server/rules.js';
import { induceRules } from '../server/foil.js';
import { applyRules, evaluateAccuracy, recommendImages, predicateImportance } from '../server/labeling.js';
import { validateFeatures } from '../server/extract.js';

const cfg = {
  classes: ['house', 'tower'],
  objectTypes: [{ name: 'circle' }, { name: 'square' }, { name: 'triangle' }],
  attributes: [{ name: 'red' }],
  relations: [{ name: 'above' }, { name: 'inside' }],
  sceneAttributes: [{ name: 'crowded' }],
};

const house = (extra = []) => ({
  objects: [{ id: 'o1', type: 'triangle', attributes: [] }, { id: 'o2', type: 'square', attributes: [] }, ...extra],
  relations: [{ subject: 'o1', predicate: 'above', object: 'o2' }],
  scene: [],
});
const tower = (extra = []) => ({
  objects: [{ id: 'o1', type: 'circle', attributes: ['red'] }, { id: 'o2', type: 'circle', attributes: [] }, ...extra],
  relations: [{ subject: 'o1', predicate: 'above', object: 'o2' }],
  scene: [],
});
const noisyTower = () => tower([{ id: 'o3', type: 'triangle', attributes: [] }]);

test('parse and format round trip', () => {
  const text = 'house :- triangle(X), square(Y), above(X, Y).\n@locked tower :- circle(X), circle(Y), above(X, Y), not triangle(_).';
  const rules = parseRules(text, cfg);
  assert.equal(rules.length, 2);
  assert.equal(rules[1].locked, true);
  assert.equal(formatClause(rules[0]), 'house :- triangle(X), square(Y), above(X, Y).');
  assert.throws(() => parseRules('house :- above(X).', cfg), /takes 2/);
  assert.throws(() => parseRules('cat :- circle(X).', cfg), /unknown class/);
});

test('coverage uses distinct objects and negation', () => {
  const [r] = parseRules('tower :- circle(X), circle(Y), above(X, Y), not triangle(_).', cfg);
  assert.equal(covers(r.body, compileFacts(tower())), true);
  assert.equal(covers(r.body, compileFacts(noisyTower())), false);
  const [two] = parseRules('tower :- circle(X), circle(Y).', cfg);
  assert.equal(covers(two.body, compileFacts(house([{ id: 'o3', type: 'circle' }]))), false);
});

test('FOIL induces discriminative rules, respects locks and bans', () => {
  const ex = [house(), house(), tower(), noisyTower()].map((f, i) => ({ id: `i${i}`, label: i < 2 ? 'house' : 'tower', facts: compileFacts(f) }));
  const rules = induceRules(ex, cfg);
  const preds = applyRules(rules, { a: house(), b: tower(), c: noisyTower() });
  assert.equal(preds.a.label, 'house');
  assert.equal(preds.b.label, 'tower');
  assert.equal(preds.c.label, 'tower');
  const banned = rules.filter((r) => r.head === 'house').map(clauseSignature);
  const rules2 = induceRules(ex, cfg, { banned });
  for (const r of rules2) assert.ok(!banned.includes(clauseSignature(r)));
  const locked = parseRules('@locked house :- square(X).', cfg);
  const rules3 = induceRules(ex, cfg, { locked });
  assert.ok(rules3.some((r) => r.locked && r.head === 'house'));
});

test('evaluation, recommendation and importance', () => {
  const rules = parseRules('house :- triangle(X), square(Y), above(X, Y).\ntower :- circle(X), circle(Y).', cfg).map((r, i) => ({ ...r, id: `r${i}`, stats: { p: 2, n: 0 } }));
  const acc = evaluateAccuracy(rules, { h1: house(), h2: tower(), h3: { objects: [], relations: [], scene: [] } }, { h1: 'house', h2: 'tower', h3: 'tower' }, cfg.classes);
  assert.equal(acc.perClass.house.recall, 1);
  assert.equal(acc.perClass.tower.recall, 0.5);
  assert.ok(Math.abs(acc.overall.accuracy - 2 / 3) < 1e-9);
  const feats = { a: house(), b: tower(), c: { objects: [], relations: [], scene: [] } };
  const rec = recommendImages(feats, applyRules(rules, feats), { a: 'house' }, 2);
  assert.equal(rec.length, 2);
  assert.ok(!rec.find((r) => r.imageId === 'a'));
  const labeled = [{ label: 'house', facts: compileFacts(house()) }, { label: 'tower', facts: compileFacts(tower()) }];
  const imp = predicateImportance(rules, labeled, cfg);
  assert.equal(imp.literals.r0.length, 3);
  assert.equal(imp.palette.house[0].gain > 0, true);
});

test('extracted features are validated against the vocabulary', () => {
  const ec = { extractAttributes: true, extractRelations: true, extractScene: true };
  const f = validateFeatures(
    {
      objects: [{ id: 'a', type: 'Circles', attributes: ['red', 'shiny'] }, { id: 'b', type: 'dog' }, { id: 'c', type: 'square' }],
      relations: [{ subject: 'a', predicate: 'inside', object: 'c' }, { subject: 'a', predicate: 'near', object: 'c' }, { subject: 'a', predicate: 'above', object: 'b' }],
      scene: ['crowded', 'sunny'],
    },
    cfg,
    ec,
  );
  assert.deepEqual(f.objects.map((o) => o.type), ['circle', 'square']);
  assert.deepEqual(f.objects[0].attributes, ['red']);
  assert.deepEqual(f.relations, [{ subject: 'a', predicate: 'inside', object: 'c' }]);
  assert.deepEqual(f.scene, ['crowded']);
});
