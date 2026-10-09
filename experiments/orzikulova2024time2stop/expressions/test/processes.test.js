import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from '../server/store.js';
import * as P from '../server/processes.js';
import { extractJson } from '../server/model.js';

async function trained() {
  const s = freshState(42);
  s.jobs = {};
  P.p1Select(s, ['Snapgram', 'Tubeview']);
  s.label_prompt.session_ids.forEach((id, i) => P.p1Label(s, id, i % 2 ? 'overuse' : 'not_overuse'));
  P.p1Compose(s);
  await P.startTraining(s);
  return s;
}

test('process 1: select, extract, label prompt, compose, train', async () => {
  const s = await trained();
  assert.ok(s.usage_context.length > 0);
  assert.ok(s.usage_context.every((u) => ['Snapgram', 'Tubeview'].includes(u.app)));
  assert.equal(s.training_features.length, s.usage_context.length);
  assert.ok(s.label_prompt.session_ids.length >= 8);
  const td = s.training_data_versions[0];
  assert.equal(td.rows.filter((r) => r.source === 'me').length, s.label_prompt.session_ids.length);
  assert.equal(s.jobs.train.status, 'done');
  assert.equal(s.model_versions[0].model.kind, 'logistic');
});

test('process 2: monitor round, feedback, response, retrain loop', async () => {
  const s = await trained();
  P.simOpen(s, 'Tubeview');
  P.simAdvance(s, 60);
  assert.equal(P.checkDue(s), true);
  const r = await P.p2Check(s);
  assert.ok(['overuse', 'not_overuse'].includes(r.overuse_prediction.label));
  assert.ok(Object.keys(r.feature_importances).length === 8);
  if (r.overuse_prediction.label === 'not_overuse') return; // round ends
  assert.ok(r.explanations.length > 0 && r.intervention);
  // process 3
  const details = P.p3Detail(s, r.id, r.explanations[0].feature);
  assert.ok(details.length >= 2);
  P.p2Feedback(s, r.id, 'overuse');
  P.p2Respond(s, r.id, { action: 'close_app', note: 'too long' });
  assert.equal(r.app_access, 'blocked');
  assert.equal(s.sim.open, null);
  assert.throws(() => P.simOpen(s, 'Tubeview'), /blocked/);
  assert.equal(s.training_data_versions.length, 2);
  assert.equal(s.training_data_versions[1].rows.length, s.training_data_versions[0].rows.length + 1);
  while (s.jobs.train.status === 'running') await new Promise((res) => setTimeout(res, 10));
  assert.equal(s.model_versions.length, 2);
  assert.equal(s.model_versions[1].training_data_version, 2);
});

test('long session is predicted overuse with the local model', async () => {
  const s = await trained();
  P.simOpen(s, 'Tubeview');
  P.simAdvance(s, 120);
  const r = await P.p2Check(s);
  assert.equal(r.overuse_prediction.label, 'overuse');
  assert.equal(r.explanations[0].direction, 'toward_overuse');
});

test('process 4: history extraction and retrospective labels', async () => {
  const s = await trained();
  const h = P.p4Extract(s);
  assert.ok(h.length > 0);
  assert.equal(h.reduce((a, x) => a + x.sessions, 0), s.usage_context.length);
  P.p4Label(s, h[0].id, 'overuse');
  assert.equal(s.retrospective_labels[h[0].id], 'overuse');
  assert.throws(() => P.p4Label(s, h[0].id, 'maybe'));
});

test('model output validation', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  const stats = Object.fromEntries(['hour_of_day', 'is_weekend', 'session_minutes', 'launches_last_hour', 'app_minutes_today', 'unlocks_today'].map((f) => [f, { mean: 1, std: 1 }]));
  const m = P.validateModel({ intercept: 'x', numeric_weights: { session_minutes: 99 }, threshold: 3 }, stats);
  assert.equal(m.numeric_weights.session_minutes, 4);
  assert.equal(m.threshold, 0.8);
  assert.equal(m.intercept, 0);
  assert.throws(() => P.validateModel({}, stats));
});
