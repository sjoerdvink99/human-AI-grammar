import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseCsv, pca2 } from '../server/vec.js';
import { extractR3R4, composeR7, translateR8, loadR1 } from '../server/process1.js';
import { matchR12, normalizeR13, selectR14, composeR15, selectR17, evaluateR18 } from '../server/process2.js';
import { assignR19, executeR22, evaluateR24 } from '../server/process3.js';
import { extractJson } from '../server/llm.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const r1raw = parseCsv(fs.readFileSync(path.join(ROOT, 'data/sample/emblems.csv'), 'utf8'));

function fakeVectors(items, seed) {
  const axes = ['a', 'b', 'c', 'd', 'e', 'f'];
  const vectors = Object.fromEntries(items.map((x, i) => [x.id, axes.map((_, j) => ((i * 7 + j * seed) % 11) / 10)]));
  return { axes, vectors };
}

function build() {
  const { r1, r2 } = loadR1(r1raw, path.join(ROOT, 'data/sample/images'));
  const { r3, r4 } = extractR3R4(r1);
  const r7 = composeR7(r4, fakeVectors(r3, 3), fakeVectors(r2, 5));
  return { r1, r2, r3, r4, r7, r8: translateR8(r7) };
}

test('csv parser handles quotes', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","he said ""hi"""\n'), [{ a: 'x, y', b: 'he said "hi"' }]);
});

test('process 1: extract, compose, project', () => {
  const { r3, r4, r7, r8 } = build();
  assert.equal(r3.length, 36);
  assert.ok(r3[0].edges.length >= 1);
  assert.equal(r4.columns.find((c) => c.name === 'founded').type, 'number');
  assert.equal(r4.columns.find((c) => c.name === 'region').type, 'category');
  assert.ok(r7.columns.some((c) => c.name === 'g_a') && r7.columns.some((c) => c.name === 'v_a'));
  assert.equal(r8.length, 36);
  for (const p of r8) assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
});

test('loadR1 rejects missing columns', () => {
  assert.throws(() => loadR1([{ id: 'a', image: 'x.png' }], '/tmp'), /structure/);
});

test('pca2 recovers the dominant direction', () => {
  const P = pca2([[0, 0], [1, 1], [2, 2], [3, 3.1]]);
  const xs = P.map((p) => Math.abs(p[0]));
  assert.ok(xs[3] > xs[1]);
});

test('process 2: match → select → compose → select → evaluate', () => {
  const { r7 } = build();
  const r12 = matchR12(r7, 'e01');
  assert.deepEqual(r12.map((t) => t.channel), ['structure', 'image', 'meta']);
  assert.ok(r12.every((t) => !t.rows.some((r) => r.id === 'e01')));
  const r13 = normalizeR13({ weights: { structure: 1, image: 0, meta: 1 }, k: 5, filters: { region: 'Lowmarsh' } }, r7);
  const r14 = selectR14(r12, r13);
  assert.ok(r14.every((t) => t.rows.every((r) => r.item.region === 'Lowmarsh')));
  const r15 = composeR15(r14, r13);
  assert.ok(r15.length <= 5);
  assert.ok(r15.every((r) => !r.ranks.image));
  const r16 = r15.map((r, i) => ({ id: r.id, relevance: i % 2 ? 0.9 : 0.2, reason: 'x' }));
  const r17 = selectR17(r15, r16, r13);
  assert.ok(r17.every((r) => r.relevance >= 0.5));
  const r18 = evaluateR18(r7.rows[0], r17, r13);
  assert.equal(r18.results, r17.length);
});

test('normalizeR13 refuses all-zero weights', () => {
  assert.throws(() => normalizeR13({ weights: { structure: 0, image: 0, meta: 0 } }), /weight/);
});

test('process 3: assign, execute, evaluate', () => {
  const { r7 } = build();
  const r9 = r7.rows.slice(0, 10);
  let r19 = assignR19(r9, [], [{ id: 'e01', label: 'A' }, { id: 'e02', label: 'B' }, { id: 'e03', label: 'A' }], ['A', 'B']);
  assert.equal(r19.length, 3);
  assert.throws(() => assignR19(r9, r19, [{ id: 'e30', label: 'A' }], ['A', 'B']), /working set/);
  assert.throws(() => assignR19(r9, r19, [{ id: 'e04', label: 'Z' }], ['A', 'B']), /unknown label/);
  const todo = r9.filter((r) => !r19.some((x) => x.id === r.id));
  const r20 = todo.map((r) => ({ id: r.id, label: 'A' }));
  const r21 = todo.map((r) => ({ id: r.id, confidence: 0.7, rationale: '' }));
  const r22 = executeR22(r9, r19, r20, r21);
  assert.equal(r22.length, 7);
  assert.ok(r22.every((x) => ['A', 'B'].includes(x.knnLabel)));
  const r24 = evaluateR24(r9, r19, r22, []);
  assert.equal(r24.labeled, 3);
  assert.equal(r24.labelDistribution.A, 2);
});

test('extractJson pulls JSON out of fenced or chatty output', () => {
  assert.deepEqual(extractJson('sure!\n```json\n{"a":[1,"}"]}\n```'), { a: [1, '}'] });
  assert.deepEqual(extractJson('result: [1,2] done'), [1, 2]);
});

test('callModel runs the CLI without CLAUDECODE and validates output', async () => {
  process.env.CLAUDE_BIN = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
  process.env.CLAUDECODE = '1';
  const { translateGraphs } = await import('../server/process1.js');
  const out = await translateGraphs([{ id: 'zz' + Date.now(), nodes: ['a'], edges: [] }]);
  const v = Object.values(out.vectors)[0];
  assert.equal(v.length, 6);
  assert.equal(v[5], 1, 'values are clamped to [0,1]');
});
