import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosine, normalize, slerp, rng } from './vec.ts';
import { kmeans } from './cluster.ts';
import { activations, conceptVectors, trainSAE, topActivating } from './sae.ts';
import { asStringArray, extractJson } from './llm.ts';
import { slerpSteps, steer } from './ops.ts';
import { applyFilter } from '../web/src/filter.ts';

const r = rng(1);
const randVec = (d: number) => normalize(Array.from({ length: d }, () => r() - 0.5));

test('slerp endpoints and unit norm', () => {
  const a = randVec(16), b = randVec(16);
  assert.ok(cosine(slerp(a, b, 0), a) > 0.9999);
  assert.ok(cosine(slerp(a, b, 1), b) > 0.9999);
  const steps = slerpSteps(a, b, 4);
  assert.equal(steps.length, 4);
  const sims = steps.map((s) => cosine(s, b));
  for (let i = 1; i < sims.length; i++) assert.ok(sims[i] > sims[i - 1]);
});

test('kmeans separates two blobs', () => {
  const c1 = randVec(8), c2 = normalize(c1.map((x) => -x));
  const vs = [...Array(10)].map(() => normalize(c1.map((x) => x + (r() - 0.5) * 0.1)))
    .concat([...Array(10)].map(() => normalize(c2.map((x) => x + (r() - 0.5) * 0.1))));
  const a = kmeans(vs, 2);
  assert.equal(new Set(a.slice(0, 10)).size, 1);
  assert.equal(new Set(a.slice(10)).size, 1);
  assert.notEqual(a[0], a[10]);
});

test('SAE trains and steering moves toward concept', () => {
  const X = [...Array(60)].map(() => randVec(12));
  const sae = trainSAE(X, { features: 6, epochs: 20 });
  const C = conceptVectors(sae);
  assert.equal(C.length, 6);
  assert.equal(activations(sae, X[0]).length, 6);
  assert.equal(topActivating(sae, X, X.map((_, i) => `s${i}`)).length, 6);
  const e = steer(X[0], C, [{ id: 2, strength: 0.8 }]);
  assert.ok(cosine(e, C[2]) > cosine(X[0], C[2]));
});

test('JSON extraction and validation', () => {
  assert.deepEqual(extractJson('```json\n["a","b"]\n```'), ['a', 'b']);
  assert.deepEqual(extractJson('Here: ["x"]'), ['x']);
  assert.throws(() => asStringArray(['a'], 2));
  assert.deepEqual(asStringArray(['a', 'b', 'c'], 2), ['a', 'b']);
});

test('filter by text, regex and cluster', () => {
  const d = ['Red apple', 'green pear', 'red car'];
  assert.deepEqual([...applyFilter(d, [0, 0, 1], { text: 'red', regex: false, clusters: [] })!], [0, 2]);
  assert.deepEqual([...applyFilter(d, [0, 0, 1], { text: '^g', regex: true, clusters: [] })!], [1]);
  assert.deepEqual([...applyFilter(d, [0, 0, 1], { text: 'red', regex: false, clusters: [1] })!], [2]);
  assert.equal(applyFilter(d, [], { text: '', regex: false, clusters: [] }), null);
});
