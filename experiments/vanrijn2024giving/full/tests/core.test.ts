import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rvl-test-'));

const { eigSym, varimax, factorAnalysis, matchByProfile } = await import('../server/analysis.ts');
const { aggregateRatings } = await import('../server/rating.ts');
const { getDB } = await import('../server/store.ts');
const { seed } = await import('../server/seed.ts');
const { applyTagSubmission } = await import('../server/tagging.ts');
const { composeIteration, dimensionFor } = await import('../server/matching.ts');
const { changeSpeed, applySpeedAndEffect } = await import('../server/audiofx.ts');
const { renderSpeech } = await import('../server/synth.ts');
const { configToEmbedding } = await import('../server/embedding.ts');

const db = getDB();
seed(db);

test('eigSym recovers eigenvalues', () => {
  const { values } = eigSym([[2, 1], [1, 2]]);
  assert.ok(Math.abs(values[0] - 3) < 1e-9 && Math.abs(values[1] - 1) < 1e-9);
});

test('varimax keeps communalities and increases simplicity', () => {
  const L = [[0.7, 0.5], [0.6, 0.6], [0.5, -0.6], [0.6, -0.5]];
  const R = varimax(L);
  const comm = (M: number[][]) => M.map((r) => r[0] ** 2 + r[1] ** 2);
  comm(L).forEach((c, i) => assert.ok(Math.abs(c - comm(R)[i]) < 1e-9));
  const crit = (M: number[][]) => [0, 1].reduce((s, j) => {
    const sq = M.map((r) => r[j] ** 2);
    const m = sq.reduce((a, b) => a + b, 0) / sq.length;
    return s + sq.reduce((a, b) => a + (b - m) ** 2, 0);
  }, 0);
  assert.ok(crit(R) >= crit(L) - 1e-9);
});

test('factor analysis finds two latent factors', () => {
  const attrs = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'];
  const items = Array.from({ length: 12 }, (_, i) => `robot-${String(i + 1).padStart(2, '0')}`);
  const raw = items.flatMap((id, i) => {
    const f1 = Math.sin(i * 1.3), f2 = Math.cos(i * 0.7);
    return attrs.map((a, j) => ({ participant: 'p', itemId: id, attribute: a, value: 3 + (j < 3 ? f1 : f2) + 0.05 * Math.sin(i * j), at: 0 }));
  });
  const table = aggregateRatings(raw, items, attrs);
  const f = factorAnalysis(table, 2);
  assert.equal(f.names.length, 2);
  // a* load on one factor, b* on the other
  const main = (i: number) => (Math.abs(f.loadings[i][0]) > Math.abs(f.loadings[i][1]) ? 0 : 1);
  assert.equal(new Set([main(0), main(1), main(2)]).size, 1);
  assert.equal(new Set([main(3), main(4), main(5)]).size, 1);
  assert.notEqual(main(0), main(3));

  // process 9 matching ranks the robot whose scores equal the profile first
  db.matchChains['robot-03'].done = true;
  db.matchChains['robot-07'].done = true;
  const cands = matchByProfile(f.robotScores['robot-07'], f);
  assert.equal(cands[0].robot.id, 'robot-07');
  assert.ok(cands[0].similarity > cands[1].similarity);
});

test('tags are removed after two flags and chain stops at target', () => {
  db.settings.tagParticipantsTarget = 3;
  let c = applyTagSubmission('image', 'robot-01', 'p1', [], ['Friendly', 'cute', 'boxy']);
  const id = c.tags.find((t) => t.text === 'cute')!.id;
  c = applyTagSubmission('image', 'robot-01', 'p2', [{ tagId: id, rating: null, flag: true }], ['metal']);
  assert.equal(c.tags.find((t) => t.id === id)!.removed, false);
  c = applyTagSubmission('image', 'robot-01', 'p3', [{ tagId: id, rating: null, flag: true }], []);
  assert.equal(c.tags.find((t) => t.id === id)!.removed, true);
  assert.equal(c.done, true);
  assert.throws(() => applyTagSubmission('image', 'robot-01', 'p4', [], ['x']));
});

test('compose takes the median for sliders and majority for effects', () => {
  const chain = db.matchChains['robot-02'];
  chain.history[0] = { iteration: 0, dimension: dimensionFor(0), sentence: 's', choices: [-2, 0.67, 1.33, 1.33, 2].map((v, i) => ({ participant: `p${i}`, value: v, at: 0 })), before: chain.config, after: null };
  composeIteration(chain);
  assert.equal(chain.config.dims[0], 1.33);
  assert.equal(chain.iteration, 1);
  chain.iteration = 6;
  assert.equal(dimensionFor(6).kind, 'effect');
  chain.history[6] = { iteration: 6, dimension: dimensionFor(6), sentence: 's', choices: ['echo', 'robotic', 'echo', 'none', 'robotic', 'echo'].map((v, i) => ({ participant: `p${i}`, value: v as 'echo', at: 0 })), before: chain.config, after: null };
  composeIteration(chain);
  assert.equal(chain.config.effect, 'echo');
});

test('audio pipeline: speech renders, speed changes length, effects stay finite', () => {
  const v = { f0_hz: 120, pitch_range: 1, formant_scale: 1, breathiness: 0.1, jitter: 0.1, open_quotient: 0.5, tempo: 1, tilt: 0.5 };
  const x = renderSpeech([{ p: 'SIL', dur_ms: 50, stress: 0, pitch_st: 0 }, { p: 'HH', dur_ms: 60, stress: 0, pitch_st: 0 }, { p: 'AH', dur_ms: 120, stress: 1, pitch_st: 2 }, { p: 'L', dur_ms: 70, stress: 0, pitch_st: 0 }, { p: 'OW', dur_ms: 200, stress: 1, pitch_st: -2 }], v);
  assert.ok(x.length > 10000 && x.every(Number.isFinite));
  const fast = changeSpeed(x, 1.4);
  assert.ok(Math.abs(fast.length - x.length / 1.4) < 50);
  for (const e of ['none', 'robotic', 'metallic', 'echo', 'reverb', 'chorus', 'telephone'] as const) {
    assert.ok(applySpeedAndEffect(x, 0.8, e).every(Number.isFinite), e);
  }
  assert.deepEqual(configToEmbedding({ dims: [0, 0, 0, 0, 0], speed: 1, effect: 'none' }), new Array(8).fill(0));
});
