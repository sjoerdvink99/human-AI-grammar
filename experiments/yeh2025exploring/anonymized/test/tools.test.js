import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../server/tools.js';
import { extractJSON } from '../server/llm.js';

const r = T.rng(1);
const X = Array.from({ length: 40 }, (_, i) => Array.from({ length: 16 }, (_, d) => Math.min(1, Math.max(0, (d === i % 4 ? 0.8 : 0.1) + (r() - 0.5) * 0.1))));

test('PCA projects to 2-D deterministically and reuses the fit', () => {
  const p = T.fitPCA(X);
  const a = T.projectPCA(p, X), b = T.projectPCA(T.fitPCA(X), X);
  assert.equal(a[0].length, 2);
  assert.deepEqual(a, b);
});

test('kmeans finds the 4 planted groups', () => {
  const { labels } = T.kmeans(X, 4);
  for (let g = 0; g < 4; g++) assert.equal(new Set(labels.filter((_, i) => i % 4 === g)).size, 1);
});

test('SAE trains, features are unit vectors, steering moves activations', () => {
  const sae = T.trainSAE(X, { k: 6, epochs: 300 });
  sae.Wd.forEach(w => assert.ok(Math.abs(Math.hypot(...w) - 1) < 1e-6));
  const acts = T.encodeSAE(sae, X[0]);
  const j = acts.indexOf(Math.max(...acts));
  const y = T.steer(sae, X[0], [{ feature: j, target: 0 }], 1);
  assert.ok(T.encodeSAE(sae, y)[j] < acts[j]);
  assert.ok(y.every(v => v >= 0 && v <= 1));
});

test('interpolate, inRegion, filterTexts', () => {
  assert.deepEqual(T.interpolate([0], [1], 3).map(v => v[0]), [0.25, 0.5, 0.75]);
  assert.deepEqual(T.inRegion([[0, 0], [2, 2]], ['a', 'b'], { x0: -1, y0: -1, x1: 1, y1: 1 }), ['a']);
  assert.deepEqual(T.filterTexts(['cat', 'dog'], [[0.9], [0.1]], [0, 1], ['x'], { axis: 'x', min: 0.5 }), [0]);
  assert.deepEqual(T.filterTexts(['cat', 'dog'], [[0.9], [0.1]], [0, 1], ['x'], { clusters: [1] }), [1]);
});

test('extractJSON tolerates fences and prose', () => {
  assert.deepEqual(extractJSON('Sure:\n```json\n["a","b]"]\n```'), ['a', 'b]']);
  assert.deepEqual(extractJSON('x {"text":"hi {"} y'), { text: 'hi {' });
});
