import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/state.mjs';
import { datasetFromCsv } from '../server/datasets.mjs';
import { pruneTemplate, pointsInRegion, distanceMatrix } from '../server/space.mjs';
import { archFromOps, opsToMask, masksToArchs, mutate } from '../server/search.mjs';
import { makeRng } from '../server/rng.mjs';

const wait = (cond, ms = 60000) => new Promise((res, rej) => {
  const t0 = Date.now();
  const iv = setInterval(() => {
    if (cond()) { clearInterval(iv); res(); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error('timeout')); }
  }, 20);
});

test('full walk through processes 1–6', async () => {
  const app = createApp({ generationDelay: 1 });
  // P1
  app.selectDataset('moons');
  const t1 = app.snapshot().template;
  assert.equal(t1.version, 1);
  app.modifyTemplate({ ...t1, epochs: 8, layers: t1.layers.slice(0, 3) });
  assert.equal(app.snapshot().template.version, 2);
  app.train();
  await wait(() => app.s.training.status === 'done');
  const loss = app.snapshot().training.loss;
  assert.equal(loss.length, 8);
  assert.ok(loss.at(-1) < loss[0], 'training loss decreases');
  // P2
  app.startSearch({ populationSize: 12, elite: 3 });
  await wait(() => app.s.search.generation >= 3);
  app.pauseSearch();
  const sr = app.snapshot().search;
  assert.equal(sr.population.length, 12);
  assert.ok(sr.population.every((p) => p.score >= 0 && p.score <= 1));
  // P3
  app.computeSpace(80);
  const sp = app.snapshot().space;
  assert.equal(sp.positions.length, sp.sampled.length);
  assert.ok(sp.scores.some((v) => v !== null), 'population members are coloured by validation score');
  // P4
  app.selectRegion({ x0: 0, x1: 0.6, y0: 0, y1: 0.6 }, 5);
  const sp2 = app.snapshot().space;
  assert.ok(sp2.regionCandidates.length > 0);
  assert.ok(sp2.focusedCandidates.length > 0);
  // P5
  const pf = app.snapshot().search.pathFrequency;
  assert.equal(pf.length, 3);
  app.prune([{ layer: 0, op: 'sigmoid' }], 'prune');
  const t3 = app.snapshot().template;
  assert.equal(t3.version, 3);
  assert.equal(t3.layers[0].ops.find((o) => o.kind === 'sigmoid').enabled, false);
  app.resumeSearch();
  await wait(() => app.s.search.generation >= 5);
  assert.ok(app.s.search.population.every((a) => a.ops[0] !== 'sigmoid'), 'pruned op is gone from the population');
  // P6
  app.stopAndFinalize();
  await wait(() => app.s.final.status === 'done');
  const f = app.snapshot().final;
  assert.ok(f.testAccuracy > 0.5, `final accuracy ${f.testAccuracy}`);
  assert.equal(app.snapshot().search.stop, 'stopped');
});

test('csv upload validates input', () => {
  assert.throws(() => datasetFromCsv('x', 'a,b\n1,2'), /at least 11 rows/);
  const rows = ['a,b,label', ...Array.from({ length: 20 }, (_, i) => `${i},${i * 2},${i % 2 ? 'x' : 'y'}`)].join('\n');
  const ds = datasetFromCsv('ok', rows);
  assert.deepEqual(ds.classes, ['x', 'y']);
});

test('prune refuses to empty a layer', () => {
  const t = { hidden: 8, epochs: 1, lr: 0.01, batch: 8, layers: [{ ops: [{ kind: 'relu', enabled: true }, { kind: 'tanh', enabled: false }] }] };
  assert.throws(() => pruneTemplate(t, [{ layer: 0, op: 'relu' }], 'prune'));
});

test('mask translation round-trips and repairs disabled ops', () => {
  const rng = makeRng(1);
  const ops = ['relu', 'identity', 'tanh'];
  const t = { layers: [0, 1, 2].map(() => ({ ops: ['relu', 'tanh', 'sigmoid', 'residual', 'identity'].map((kind) => ({ kind, enabled: kind !== 'identity' })) })) };
  const [a] = masksToArchs([opsToMask(ops)], t, rng);
  assert.equal(a.ops[0], 'relu');
  assert.notEqual(a.ops[1], 'identity');
  const m = mutate([opsToMask(ops)], t, 1, rng)[0];
  assert.equal(m.reduce((x, y) => x + y, 0), 3);
  assert.deepEqual(distanceMatrix([archFromOps(ops), archFromOps(['relu', 'relu', 'relu'])])[0][1], 2);
  assert.deepEqual(pointsInRegion([[0.1, 0.1], [0.9, 0.9]], { x0: 0, x1: 0.5, y0: 0, y1: 0.5 }), [0]);
});
