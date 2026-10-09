import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../server/rng.js';
import { loadDataset, listDatasets } from '../server/datasets.js';
import { defaultTemplateFor, applyEdit, randomMask, maskToArch, OPS } from '../server/template.js';
import { createWeights, syncWeights, trainSteps, evaluateArch } from '../server/supernet.js';
import { createSearch, runGeneration, crossover, mutate, pathFrequency } from '../server/evolution.js';
import { graphEditDistance, tsne } from '../server/overview.js';
import { createApp } from '../server/app.js';

test('datasets are listed and split 60/20/20', () => {
  const list = listDatasets();
  assert.ok(list.length >= 5);
  const d = loadDataset('moons');
  assert.equal(d.train.length + d.val.length + d.test.length, d.rows.length);
  assert.equal(d.val.length, d.rows.length * 0.2);
});

test('masks are one-hot per edge and respect template ops', () => {
  const t = defaultTemplateFor(loadDataset('xor'));
  const rng = makeRng(1);
  const m = randomMask(t, rng);
  t.cells.forEach((c, ci) => c.edges.forEach((e, ei) => {
    assert.equal(m[ci][ei].length, e.ops.length);
    assert.equal(m[ci][ei].reduce((a, b) => a + b, 0), 1);
  }));
  const edge = t.cells[0].edges[0];
  const t2 = applyEdit(t, { type: 'fixPaths', paths: [`${edge.key}|tanh`] });
  assert.equal(t2.version, 2);
  for (let i = 0; i < 20; i++) assert.equal(maskToArch(t2, randomMask(t2, rng)).cells[0][0].op, 'tanh');
  assert.throws(() => applyEdit(t2, { type: 'removePaths', paths: [`${edge.key}|tanh`] }));
});

test('template edits add and remove nodes and keep op choices', () => {
  const t = defaultTemplateFor(loadDataset('moons'));
  const c = t.cells[0];
  const t2 = applyEdit(t, { type: 'toggleOp', cell: c.id, edge: c.edges[0].key, op: 'zero' });
  assert.ok(!t2.cells[0].edges[0].ops.includes('zero'));
  const t3 = applyEdit(t2, { type: 'addNode', cell: c.id });
  assert.equal(t3.cells[0].nodes, c.nodes + 1);
  assert.ok(!t3.cells[0].edges[0].ops.includes('zero'));
  const t4 = applyEdit(t3, { type: 'addCell' });
  assert.equal(t4.cells.length, t.cells.length + 1);
});

test('one-shot training lowers loss and candidates beat chance', () => {
  const d = loadDataset('moons');
  const t = defaultTemplateFor(d);
  const rng = makeRng(2);
  const w = createWeights();
  syncWeights(w, t, rng);
  const first = trainSteps(w, t, d, rng, 20);
  const later = trainSteps(w, t, d, rng, 400).slice(-50);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mean(later) < mean(first));
  const acc = evaluateArch(w, t, maskToArch(t, randomMask(t, rng)), d.val);
  assert.ok(acc > 0.6, `accuracy ${acc}`);
});

test('evolution keeps elites, crossover/mutation produce valid masks', () => {
  const d = loadDataset('blobs');
  const t = defaultTemplateFor(d);
  const rng = makeRng(3);
  const w = createWeights();
  syncWeights(w, t, rng);
  trainSteps(w, t, d, rng, 100);
  const s = createSearch();
  runGeneration(s, w, t, d, rng);
  runGeneration(s, w, t, d, rng);
  assert.equal(s.population.length, 20);
  assert.equal(s.history.length, 2);
  assert.ok(Object.keys(s.pathFitness).length > 0);
  const kids = mutate(crossover(s.population.slice(0, 4), rng), t, s, rng);
  for (const k of kids) maskToArch(t, k); // throws on invalid masks
  const f = pathFrequency(s.population);
  const e0 = t.cells[0].edges[0].key;
  const total = OPS.reduce((a, o) => a + (f[`${e0}|${o}`] || 0), 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

test('graph edit distance and t-SNE separate clusters', () => {
  const t = defaultTemplateFor(loadDataset('moons'));
  const rng = makeRng(4);
  const a = maskToArch(t, randomMask(t, rng));
  assert.equal(graphEditDistance(a, a), 0);
  const pts = [];
  for (let c = 0; c < 3; c++) for (let i = 0; i < 30; i++) pts.push([0, 1, 2].map((d) => (d === c ? 8 : 0) + rng.normal()));
  const D = pts.map((p) => pts.map((q) => Math.hypot(...p.map((v, i) => v - q[i]))));
  const Y = tsne(D, rng, { iterations: 300 });
  const centroid = (k) => [0, 1].map((d) => Y.slice(k * 30, k * 30 + 30).reduce((s, p) => s + p[d], 0) / 30);
  const c0 = centroid(0), c1 = centroid(1);
  assert.ok(Math.hypot(c0[0] - c1[0], c0[1] - c1[1]) > 0.2);
});

test('full walk through all six processes', () => {
  const app = createApp({ seed: 7 });
  app.selectDataset('circles');                                   // P1 select + tool select
  app.editTemplate({ type: 'addNode', cell: app.state.template.cells[0].id }); // P1 modify
  app.setTraining(true);
  for (let i = 0; i < 30; i++) app.tick();                        // P1 train
  app.setTraining(false);
  assert.ok(app.state.trainingLoss.length > 0);
  app.setSearch('start');
  for (let i = 0; i < 5; i++) app.tick();                         // P2 loop
  app.setSearch('pause');                                         // P3 overview on pause
  const ov = app.state.overview;
  assert.ok(ov.points.some((p) => p.evaluated) && ov.points.some((p) => !p.evaluated));
  const info = app.selectRegion({ x0: 0, x1: 1, y0: 0, y1: 1 }); // P4
  assert.ok(info.focused.length > 0);
  app.setSearch('step');
  assert.ok(app.state.search.population.some((a) => a.origin === 'region'));
  const key = app.state.template.cells[0].edges[0].key;           // P5
  app.editTemplate({ type: 'removePaths', paths: [`${key}|zero`] });
  assert.ok(app.state.search.population.every((a) => a.cells[0][0].op !== 'zero'));
  app.setSearch('step');
  const final = app.stopAndSelect();                              // P6
  assert.ok(final.testAccuracy >= 0 && final.testAccuracy <= 1);
  assert.equal(app.state.mode, 'stopped');
});
