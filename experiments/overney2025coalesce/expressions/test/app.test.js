import test from 'node:test';
import assert from 'node:assert/strict';
import { composeDraftPrompt, topicDistribution, topicCounts } from '../lib/tools.js';
import { validateQuestionnaire, normalizeQuestion, emptyContext } from '../lib/schemas.js';
import * as ops from '../lib/operations.js';
import { server } from '../server.js';

const ctx = { ...emptyContext(), title: 'Gym survey', objective: 'Measure exercise habits' };

test('tool_1 compose includes context and guidance', () => {
  const p = composeDraftPrompt(ctx, 'Be neutral.');
  assert.match(p, /Gym survey/);
  assert.match(p, /Be neutral\./);
  assert.match(p, /Target population: \(not specified\)/);
});

test('tool_2 translate counts questions per topic and renders SVG', () => {
  const counts = topicCounts(['A', 'B'], [{ questionId: 'q1', topics: ['A'] }, { questionId: 'q2', topics: ['A'] }]);
  assert.deepEqual(counts, [{ topic: 'A', count: 2 }, { topic: 'B', count: 0 }]);
  const svg = topicDistribution(['A', 'B<'], []);
  assert.match(svg, /^<svg/);
  assert.match(svg, /B&lt;/);
  assert.match(svg, /0 — gap/);
});

test('questionnaire validation drops invalid questions and enforces options', () => {
  assert.equal(normalizeQuestion({ text: 'x', type: 'single_choice', options: ['a'] }, 'q'), null);
  assert.deepEqual(normalizeQuestion({ text: 'x', type: 'open_ended', options: ['a'] }, 'q').options, []);
  assert.throws(() => validateQuestionnaire({ questions: [] }));
  const v = validateQuestionnaire({ title: 'T', introduction: '', questions: [{ text: 'Q', type: 'rating', options: [] }] });
  assert.equal(v.questions[0].options.length, 5);
});

test('all model operations run end-to-end (mock provider)', async () => {
  const { contextSuggestions } = await ops.suggestContext({ projectContext: ctx });
  assert.ok(contextSuggestions.length);
  const { questionnaire } = await ops.generateQuestionnaire({ draftPrompt: composeDraftPrompt(ctx, '') });
  const q = questionnaire.questions[1];
  const target = { questionId: q.id, part: 'question', optionIndex: null, text: q.text };
  assert.ok((await ops.rewordOptions({ questionnaire, projectContext: ctx, target })).rewordings.length);
  assert.ok((await ops.rewordOptions({ questionnaire, projectContext: ctx, target, request: 'simpler' })).rewordings.length);
  const qc = await ops.checkQuality({ questionnaire, target });
  assert.equal(qc.qualityChecks.checks.length, 8);
  assert.equal(qc.rationales.length, 1);
  const fixes = await ops.fixFromChecks({ questionnaire, target, qualityChecks: qc.qualityChecks, rationales: qc.rationales });
  assert.equal(fixes.checkRewordings[0].id, q.id);
  const { topics } = await ops.generateTopics({ projectContext: ctx, questionnaire });
  const { topicAssignments } = await ops.assignTopics({ questionnaire, topics });
  assert.equal(topicAssignments.length, questionnaire.questions.length);
  assert.ok(topicAssignments.every((a) => a.topics.every((t) => topics.includes(t))));
  const topic = topicAssignments[0].topics[0];
  assert.ok((await ops.suggestAdditions({ projectContext: ctx, questionnaire, topicAssignments, topic })).additionSuggestions.length);
  const del = await ops.suggestDeletions({ projectContext: ctx, questionnaire, topicAssignments, topic });
  const allowed = topicAssignments.filter((a) => a.topics.includes(topic)).map((a) => a.questionId);
  assert.ok(del.deletionSuggestions.every((s) => allowed.includes(s.questionId)));
});

test('server exposes API and static files', async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/lib/tools.js`)).status, 200);
    assert.equal((await fetch(`${base}/lib/model.js`)).status, 404);
    const r = await fetch(`${base}/api/suggestContext`, { method: 'POST', body: JSON.stringify({ projectContext: ctx }) });
    assert.equal(r.status, 200);
    assert.equal((await fetch(`${base}/api/nope`, { method: 'POST', body: '{}' })).status, 404);
  } finally { server.close(); }
});
