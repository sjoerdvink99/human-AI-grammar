import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_SCRIPT, validateScript } from '../public/shared/script.js';
import { computeLayout, translateGesture, validateAction, executeAction, applySketch, addConstraint, pav, linePoints } from '../public/shared/layout.js';
import { buildPrompt } from '../server/agent.mjs';

const s = SAMPLE_SCRIPT;

test('sample script is valid', () => assert.deepEqual(validateScript(s), []));

test('pav is nondecreasing', () => {
  const r = pav([3, 1, 2, 5], [1, 1, 1, 1]);
  for (let i = 1; i < r.length; i++) assert.ok(r[i] >= r[i - 1]);
});

test('initial layout keeps session members adjacent with gaps', () => {
  const L = computeLayout(s);
  for (let t = 0; t < s.timeframes; t++) {
    const all = L.orders[t].flatMap((g) => g.members.map((m) => L.y[m][t]));
    for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] >= 0.999, `gap at t=${t}`);
    for (const g of L.orders[t]) for (let k = 1; k < g.members.length; k++)
      assert.ok(Math.abs(L.y[g.members[k]][t] - L.y[g.members[k - 1]][t] - 1) < 1e-6);
  }
  assert.ok(L.metrics.crossings >= 0);
});

test('drag gesture translates to an order constraint that is honoured', () => {
  const L = computeLayout(s);
  const t = 0;
  const sorted = Object.keys(L.y).filter((m) => L.y[m][t] !== null).sort((a, b) => L.y[a][t] - L.y[b][t]);
  const bottom = sorted[sorted.length - 1];
  const c = translateGesture(L, s, { kind: 'drag', char: bottom, t, targetY: -1 });
  assert.equal(c.type, 'order');
  assert.equal(c.above, bottom);
  const L2 = computeLayout(s, addConstraint([], c));
  assert.ok(L2.y[bottom][t] < L2.y[c.below][t]);
});

test('straighten keeps a line flat over its run', () => {
  const c = translateGesture(computeLayout(s), s, { kind: 'dblclick', char: 'theo', t: 5 });
  const L = computeLayout(s, [c]);
  const vals = L.y.theo.slice(c.from, c.to);
  const spread = Math.max(...vals) - Math.min(...vals);
  const before = computeLayout(s).y.theo.slice(c.from, c.to);
  assert.ok(spread <= Math.max(...before) - Math.min(...before) + 1e-6);
});

test('validateAction rejects bad actions', () => {
  const L = computeLayout(s);
  assert.equal(validateAction(s, L, { type: 'order', above: 'x', below: 'mara', from: 0, to: 2 }).ok, false);
  assert.equal(validateAction(s, L, { type: 'spacing', value: 9 }).ok, false);
  const ok = validateAction(s, L, { type: 'order', above: 'theo', below: 'mara', from: 0, to: 2 });
  assert.ok(ok.ok);
  const L2 = executeAction(s, L, ok.action);
  assert.equal(L2.constraints.length, 1);
});

test('sketch bends lines in the region', () => {
  const L = computeLayout(s);
  const y0 = L.y.mara[0];
  const L2 = applySketch(L, { x0: 0, x1: 2, y0: y0 - 0.5, y1: y0 + 0.5 }, [[0, y0], [0.3, y0 - 2], [0.6, y0]]);
  assert.ok(L2.sketches[0].chars.includes('mara'));
  const pts = linePoints(L2, 'mara')[0];
  assert.ok(pts.some(([, y]) => y < y0 - 1));
});

test('agent prompt contains goal and characters', () => {
  const p = buildPrompt({ script: s, layout: computeLayout(s), goal: 'fewer-crossings', history: [] });
  assert.match(p, /fewer-crossings|crossings/);
  assert.match(p, /mara/);
});
