import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MODEL_PROVIDER = 'mock';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'systemx-'));

const { setMockHandler, extractJson } = await import('../server/llm.mjs');
const { FEATURE_NAMES, FEATURES, DIMENSIONS, extractFeatures, cleanFeatures } = await import('../server/kinematics.mjs');
const { defaultRulesText, parseRules, modifyRules, executeRules } = await import('../server/rules.mjs');
const { composeHybrid, assignPredictions } = await import('../server/hybrid.mjs');
const { demoTrainingSet, synthesizeMotion, impairedParams } = await import('../server/synthetic.mjs');
const { store } = await import('../server/store.mjs');
const pipeline = await import('../server/pipeline.mjs');
const { motionFromCsv, motionToCsv } = await import('../server/csv.mjs');

setMockHandler((task) => {
  if (task === 'model train') return {
    dimensions: Object.fromEntries(DIMENSIONS.map((d) => [d, { weights: Object.fromEntries(FEATURE_NAMES.filter((f) => FEATURES[f].dimension === d).map((f) => [f, 1])), rationale: 'mock' }])),
    references: Object.fromEntries(FEATURE_NAMES.map((f) => [f, { basis: 'ratio', poor: 0.5, good: 1 }])),
    summary: 'mock model',
  };
  if (task === 'model select') return { salient_features: [{ feature: 'shoulder_flexion_max', dimension: 'range_of_motion', reason: 'low' }, { feature: 'bogus_extra', dimension: 'smoothness', reason: 'x' }].slice(0, 1) };
  if (task === 'model evaluate') return { scores: { range_of_motion: 0.4, smoothness: 0.6, compensation: 0.9 }, explanations: {} };
  throw new Error('unknown task');
});

test('extractJson tolerates fences', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('feature extraction separates healthy from impaired', () => {
  const healthy = cleanFeatures(extractFeatures(synthesizeMotion(impairedParams({ rom: 0, smooth: 0, comp: 0 }), 1)));
  const impaired = cleanFeatures(extractFeatures(synthesizeMotion(impairedParams({ rom: 0.9, smooth: 0.9, comp: 0.9 }), 1)));
  assert.ok(healthy.shoulder_flexion_max > impaired.shoulder_flexion_max + 50);
  assert.ok(impaired.velocity_peaks > healthy.velocity_peaks);
  assert.ok(impaired.trunk_forward_lean > healthy.trunk_forward_lean + 10);
});

test('rules: parse, execute, modify', () => {
  const text = defaultRulesText();
  assert.equal(parseRules(text).length, 7);
  const t2 = modifyRules(text, { feature: 'trunk_lateral_tilt', action: 'include' });
  assert.equal(parseRules(t2).length, 8);
  const t3 = modifyRules(t2, { feature: 'velocity_peaks', action: 'threshold', threshold: 5 });
  assert.match(t3, /affected\(velocity_peaks\) <= 5/);
  const t4 = modifyRules(t3, { feature: 'log_jerk', action: 'remove' });
  assert.ok(!t4.includes('log_jerk'));
  assert.throws(() => modifyRules(t4, { feature: 'log_jerk', action: 'remove' }));
  assert.throws(() => parseRules('smoothness: affected(nope) <= 1'));
  const f = { ...Object.fromEntries(FEATURE_NAMES.map((k) => [k, 1])) };
  const { scores } = executeRules(t4, f, f);
  for (const d of DIMENSIONS) assert.ok(scores[d] >= 0 && scores[d] <= 1);
});

test('hybrid compose and assign', () => {
  const h = composeHybrid({ range_of_motion: 1, smoothness: 0, compensation: 0.5 }, { range_of_motion: 0, smoothness: null, compensation: 0.5 });
  assert.deepEqual(h, { range_of_motion: 0.5, smoothness: 0, compensation: 0.5 });
  const p = assignPredictions({ range_of_motion: 0.9, smoothness: 0.1, compensation: 0.5 });
  assert.deepEqual([p.range_of_motion.rating, p.smoothness.rating, p.compensation.rating], [2, 0, 1]);
});

test('csv round trip', () => {
  const m = synthesizeMotion({}, 3);
  const back = motionFromCsv(motionToCsv(m));
  assert.equal(back.rows.length, m.rows.length);
});

test('processes 1–4 end to end (mock model)', async () => {
  const { motions, annotations } = demoTrainingSet(8);
  store.setTraining({ source: 'test', motions, annotations });
  const { training_features, assessment_model } = await pipeline.trainProcess();
  assert.equal(training_features.rows.length, 8);
  assert.ok(Math.abs(Object.values(assessment_model.dimensions.smoothness.weights).reduce((a, b) => a + b, 0) - 1) < 0.01);

  const [p] = pipeline.createDemoPatients();
  const view = await pipeline.analyzeProcess(p.id);
  assert.equal(view.analysis_view.predictions.length, 3);
  assert.equal(view.analysis_view.features.filter((f) => f.salient).length, 1);

  const assessed = pipeline.assessProcess(p.id, { ratings: { range_of_motion: 1, smoothness: 2, compensation: 2 }, note: 'ok' });
  assert.equal(assessed.assessments.length, 1);

  const before = view.analysis_view.predictions.find((x) => x.dimension === 'compensation');
  const refined = pipeline.refineProcess(p.id, { feature: 'trunk_forward_lean', action: 'remove' });
  assert.equal(refined.assessment_rules.version, 2);
  assert.equal(refined.analysis_view.rounds.length, 2);
  const after = refined.analysis_view.predictions.find((x) => x.dimension === 'compensation');
  assert.equal(after.ml, before.ml, 'ml_scores carried forward, not recomputed');
  const reverted = pipeline.refineProcess(p.id, { action: 'revert', version: 1 });
  assert.equal(reverted.assessment_rules.text, defaultRulesText());
  assert.equal(reverted.rules_versions.length, 3);
});
