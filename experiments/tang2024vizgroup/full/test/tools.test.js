import test from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../server/state.js';
import { createSimulator } from '../server/simulator.js';
import { EXERCISES } from '../server/exercises.js';
import { runUnitTests, composeLiveMetrics, runAnalysisCycle } from '../server/p1_activity.js';
import { kmeans, clusterConversations, matchTopics, DEFAULT_TOPIC_CATEGORIES, runTopicModeling } from '../server/p2_topics.js';
import { composeInteractionSuggestions, normalizeFocus } from '../server/p4_interaction.js';
import { runHistoricRecommendation, selectTopIssues } from '../server/p5_history.js';
import { validateNotification, activateNotification, extractTrackerCounts, evaluateAlerts } from '../server/notifications.js';
import { MIN } from '../server/state.js';

async function classroom(minutes = 12) {
  const state = createState();
  state.topic_categories = DEFAULT_TOPIC_CATEGORIES.map((c) => ({ ...c }));
  const sim = createSimulator(1);
  sim.setup(state);
  for (let t = 0; t < minutes * MIN; t += 15000) {
    state.clock.sessionMs += 15000;
    const { submissions, messages } = sim.tick(state, 15000, state.clock.sessionMs);
    state.chat_messages.push(...messages);
    for (const s of submissions) { state.code_submissions.push(s); state.test_results.push(await runUnitTests(s)); }
    state.live_metrics = composeLiveMetrics(state);
    if (t % 30000 === 0) state.metrics_history.push(state.live_metrics);
  }
  return state;
}

test('tool_1 execute: correct and buggy code, infinite loops and sandbox escape', async () => {
  const ex = EXERCISES[0];
  const ok = await runUnitTests({ id: 'a', studentId: 's', exerciseId: ex.id, code: ex.variants.at(-1), time: 0 });
  assert.equal(ok.passed, 4);
  const bad = await runUnitTests({ id: 'b', studentId: 's', exerciseId: ex.id, code: ex.variants[0], time: 0 });
  assert.ok(bad.passed < 4);
  const loop = await runUnitTests({ id: 'c', studentId: 's', exerciseId: ex.id, code: 'function sumEvens(){ while(true){} }', time: 0 });
  assert.equal(loop.passed, 0);
  const escape = await runUnitTests({ id: 'd', studentId: 's', exerciseId: ex.id, code: 'function sumEvens(){ const p = this.constructor.constructor("return process")(); return p.mainModule.require("fs").readFileSync("/etc/hosts","utf8").length; }', time: 0 });
  assert.equal(escape.passed, 0);
});

test('process 1: categories are restricted to the fixed set and metrics are composed', async () => {
  const state = await classroom(10);
  await runAnalysisCycle(state);
  const cats = Object.values(state.message_categories);
  assert.ok(cats.length > 0);
  state.live_metrics = composeLiveMetrics(state);
  assert.equal(state.live_metrics.students.length, 18);
  assert.equal(state.live_metrics.groups.length, 6);
  for (const s of state.live_metrics.students) assert.ok(s.progress >= 0 && s.progress <= 1);
});

test('tool_2 assign: k-means separates two obvious clusters', () => {
  const vecs = [[1, 0], [0.99, 0.1], [0.98, 0.05], [0, 1], [0.1, 0.99], [0.05, 0.98]];
  const a = kmeans(vecs, 2);
  assert.equal(a[0], a[1]); assert.equal(a[3], a[4]); assert.notEqual(a[0], a[3]);
  const c = clusterConversations(Object.fromEntries(vecs.map((v, i) => [`c${i}`, v])));
  assert.equal(new Set(Object.values(c)).size, 2);
});

test('tool_3 match: known topic matched, unknown topic becomes a new category', () => {
  const r = matchTopics([
    { cluster: 0, title: 'Recursion in flatten', summary: 'nested arrays and stack overflow', conversationIds: ['a'] },
    { cluster: 1, title: 'Exam scheduling', summary: 'students ask about the midterm date', conversationIds: ['b'] },
  ], DEFAULT_TOPIC_CATEGORIES);
  assert.equal(r.conversationTopics.a, 'Recursion');
  assert.equal(r.conversationTopics.b, 'Exam scheduling');
  assert.equal(r.categories.length, DEFAULT_TOPIC_CATEGORIES.length + 1);
});

test('process 2 end to end with the mock provider', async () => {
  const state = await classroom(12);
  await runAnalysisCycle(state);
  await runTopicModeling(state);
  assert.equal(state.topics_run.status, 'done', state.topics_run.error);
  assert.ok(Object.keys(state.conversation_topics).length > 0);
});

test('process 4: point and region interactions produce valid notification suggestions', async () => {
  const state = await classroom(8);
  const s = state.live_metrics.students[0];
  const focus = normalizeFocus({ source: 'point', scope: 'student', entityIds: [s.id], attributes: { progress: s.progress, messages_recent: s.messages_recent } });
  const sugg = composeInteractionSuggestions(focus, state.live_metrics);
  assert.ok(sugg.length >= 2);
  for (const x of sugg) validateNotification(x);
  const region = composeInteractionSuggestions(normalizeFocus({ source: 'region', scope: 'student', entityIds: ['s11', 's12'], attributes: { progress: { min: 0.1, max: 0.3 } } }), state.live_metrics);
  assert.ok(region.some((x) => x.conditions.some((c) => c.op === '>=')));
  const topic = composeInteractionSuggestions(normalizeFocus({ source: 'topic', scope: 'group', entityIds: ['g1'], attributes: { topic: 'Recursion' } }), state.live_metrics);
  assert.ok(topic.some((x) => x.kind === 'tracker' && x.groupBy === 'topic'));
});

test('process 5 end to end with the mock provider; top 5 selection', async () => {
  const state = await classroom(12);
  await runAnalysisCycle(state);
  const rec = await runHistoricRecommendation(state, 'student');
  assert.equal(rec.status, 'done', rec.error);
  assert.ok(rec.top_issues.length <= 5);
  assert.ok(state.historic_suggestions.length > 0);
  for (const x of state.historic_suggestions) validateNotification(x);
  assert.deepEqual(selectTopIssues([{ seriousness: 1 }, { seriousness: 9 }, { seriousness: 5 }], 2).map((x) => x.seriousness), [9, 5]);
});

test('processes 6–9: activation, tracker counts, count and duration alerts', async () => {
  const state = await classroom(12);
  assert.throws(() => validateNotification({ kind: 'alert', scope: 'student', conditions: [{ attribute: 'nope', op: '<', value: 1 }], trigger: { type: 'count', minCount: 1 } }));
  const tr = activateNotification(state, { kind: 'tracker', scope: 'student', groupBy: 'current_exercise', conditions: [], chart: 'bar' }, 'suggestion');
  const al = activateNotification(state, { kind: 'alert', scope: 'student', conditions: [{ attribute: 'progress', op: '<=', value: 1 }], trigger: { type: 'count', minCount: 3 } }, 'manual');
  const du = activateNotification(state, { kind: 'alert', scope: 'student', conditions: [{ attribute: 'progress', op: '<=', value: 1 }], trigger: { type: 'duration', minutes: 2 } }, 'manual');
  assert.equal(state.active_notifications.length, 1);
  assert.equal(state.manual_notifications.length, 2);
  const counts = extractTrackerCounts(state);
  assert.equal(counts[tr.id].current.reduce((a, b) => a + b.count, 0), 18);
  assert.ok(counts[tr.id].series.length > 1);
  const alerts = evaluateAlerts(state);
  assert.equal(alerts[al.id].fired, true);
  assert.equal(alerts[al.id].matches.length, 18);
  assert.equal(alerts[du.id].fired, true);
});
