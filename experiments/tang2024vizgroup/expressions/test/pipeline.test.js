// Run with LLM_PROVIDER=mock (npm test). Walks every process once through the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runTests } from '../server/exercises.js';
import { CODE } from '../server/sim.js';
import { Engine } from '../server/engine.js';
import { highlight } from '../public/dashboard.js';

test('tool_1 execute: correct and buggy code', () => {
  for (const [ex, variants] of Object.entries(CODE)) {
    const ok = runTests({ id: 's', studentId: 'ada', groupId: 'g1', exerciseId: ex, code: variants.ok, t: 0 });
    assert.equal(ok.passed, ok.total, `${ex} ok variant passes`);
    for (const [name, code] of Object.entries(variants)) {
      if (name === 'ok') continue;
      const r = runTests({ id: 's', studentId: 'ada', groupId: 'g1', exerciseId: ex, code, t: 0 });
      assert.ok(r.passed < r.total, `${ex}/${name} fails some test`);
    }
  }
  const loop = runTests({ id: 's', studentId: 'ada', groupId: 'g1', exerciseId: 'ex1', code: 'function sumEvens(){ while(true){} }', t: 0 });
  assert.equal(loop.passed, 0);
  assert.match(loop.failures[0].error, /timed out/i);
});

async function settle(engine) {
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 5));
    if (!Object.keys(engine.running).length && !engine.summariesStale()) return;
  }
}

test('processes 1-9 end to end', async () => {
  const e = new Engine();
  e.advance(50);
  await settle(e);
  const s = e.state;
  // P1
  assert.equal(s.test_results.length, s.code_submissions.length);
  assert.equal(s.message_categories.length, s.chat_messages.length);
  assert.equal(s.group_discussion_summaries.length, 4);
  assert.equal(s.live_metrics.rows.length, 12);
  const lu = s.live_metrics.rows.find((r) => r.studentId === 'lu');
  assert.equal(lu.solved, 1);
  // P2
  await e.runTopics();
  assert.equal(s.conversation_embeddings.length, s.chat_messages.length);
  assert.ok(s.cluster_summaries.length >= 2);
  assert.equal(s.conversation_topics.length, s.chat_messages.length);
  // P4
  const sugg = e.suggestFromInteraction({ entityType: 'student', entityId: 'ivo', metric: 'failedSubmissions', value: 4 });
  assert.ok(sugg.length >= 3);
  assert.equal(sugg[0].config.scope, 'ivo');
  // P5
  await e.runHistoricAnalysis();
  assert.equal(s.student_histories.length, 12);
  assert.ok(s.top_issues.length <= 3 && s.top_issues.length > 0);
  assert.ok(s.common_issue_summary.text);
  assert.equal(s.historic_suggestions.length, s.issue_attributes.length);
  // P6
  const n1 = e.activate({ ...sugg[1].config }, sugg[1].id);
  assert.equal(s.active_notifications.length, 1);
  // P7
  e.createManual({ name: 'Frustrated', kind: 'both', scope: 'all', metric: 'frustration', op: '>=', threshold: 1 });
  assert.equal(s.manual_notifications.length, 1);
  assert.throws(() => e.createManual({ name: '', kind: 'x', scope: 'nobody', metric: 'nope', op: '?', threshold: 'a' }), /name is required/);
  // P8
  const last = s.tracker_counts.rows.at(-1);
  assert.ok(n1.id in last.counts);
  // P9
  assert.ok(s.alert_matches.some((a) => a.notificationName === 'Frustrated'));
  const before = s.alert_matches.length;
  e.refresh();
  assert.equal(s.alert_matches.length, before, 'no duplicate alerts while still matching');
});

test('highlight escapes code', () => {
  const h = highlight('const s = "<b>"; // 1 < 2');
  assert.ok(!h.includes('<b>'));
  assert.match(h, /class="kw">const/);
});
