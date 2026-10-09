import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmeans, assignClusters } from '../cluster.js';
import { interpolate, steer } from '../augment.js';
import { trainGatedSAE, encode } from '../sae.js';
import { extractJson } from '../llm.js';
import { normalize, cosine } from '../embed.js';
import { state } from '../state.js';
import { parseDataset } from '../../web/src/lib/parse.js';

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const r = rng(9);
const blob = (c: number[], n: number) => Array.from({ length: n }, () => c.map((x) => x + (r() - 0.5) * 0.2));

test('tool_3 k-means separates blobs', () => {
  const X = [...blob([0, 0, 0], 20), ...blob([5, 5, 5], 20)];
  const l = kmeans(X, 2);
  assert.equal(new Set(l.slice(0, 20)).size, 1);
  assert.notEqual(l[0], l[39]);
  assert.ok(assignClusters([...X, ...blob([-5, 5, 0], 20), ...blob([5, -5, 0], 20)]).length === 80);
});

test('tool_5 interpolate yields count unit vectors strictly between endpoints', () => {
  const a = normalize([1, 0, 0]), b = normalize([0, 1, 0]);
  const v = interpolate(a, b, 3);
  assert.equal(v.length, 3);
  for (const x of v) assert.ok(Math.abs(Math.hypot(...x) - 1) < 1e-9);
  assert.ok(cosine(v[0], a) > cosine(v[2], a));
});

test('tool_5 steer moves embedding toward concept direction', () => {
  state.concepts = [{ id: 7, label: 'x', examples: [], steerScale: 0.5, frequency: 0.1 }];
  state.conceptVectors = [[0, 1, 0]];
  const e = normalize([1, 0, 0]);
  assert.ok(steer(e, [{ id: 7, weight: 2 }])[1] > 0.5);
  assert.ok(steer(e, [{ id: 7, weight: -2 }])[1] < -0.5);
  assert.throws(() => steer(e, [{ id: 99, weight: 1 }]));
});

test('model_3 gated SAE trains and produces sparse codes', () => {
  const dirs = Array.from({ length: 4 }, () => normalize(Array.from({ length: 16 }, () => r() - 0.5)));
  const X = Array.from({ length: 200 }, () => {
    const v = new Array(16).fill(0);
    for (const d of dirs) if (r() < 0.3) d.forEach((x, i) => (v[i] += x * (1 + r())));
    return v.map((x) => x + (r() - 0.5) * 0.01);
  });
  const m = trainGatedSAE(X, { latents: 12, epochs: 20, lambda: 2 });
  const l0 = X.reduce((s, x) => s + Array.from(encode(m, x).f).filter((a) => a > 0).length, 0) / X.length;
  assert.ok(l0 < 12, `mean L0 ${l0}`);
});

test('extractJson handles fenced and bare JSON', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Here: {"labels":["x"]} done'), { labels: ['x'] });
});

test('dataset parsing: CSV with text/category columns and TXT lines', () => {
  const csv = 'id,text,label\n1,"Hello, world",greet\n2,Bye,\n';
  assert.deepEqual(parseDataset('d.csv', csv), [{ text: 'Hello, world', category: 'greet' }, { text: 'Bye', category: null }]);
  assert.equal(parseDataset('d.txt', 'a\n\nb\n').length, 2);
});
