// Process 1 — Analyze Live Student Activity
// (code_submissions + chat_messages) -> [tool_1 execute] -> test_results -> [model_1 assign] -> message_categories
// -> [model_1 generate]~ -> group_discussion_summaries -> [tool_3 compose] -> live_metrics
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { EXERCISES, TOTAL_TESTS, exerciseById } from './exercises.js';
import { COLLAB_CATEGORIES } from './attributes.js';
import { callModel } from './llm.js';
import { MIN, now } from './state.js';

const SANDBOX = join(dirname(fileURLToPath(import.meta.url)), 'sandbox.cjs');

/** tool_1 execute: run the exercise's unit tests against a submission in a sandboxed child process. */
export function runUnitTests(submission) {
  const ex = exerciseById(submission.exerciseId);
  if (!ex) throw new Error(`unknown exercise ${submission.exerciseId}`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--experimental-permission', `--allow-fs-read=${SANDBOX}`, '--no-warnings', SANDBOX], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 4000);
    child.stdout.on('data', (d) => (out += d));
    child.on('close', () => {
      clearTimeout(timer);
      let results;
      try { results = JSON.parse(out); } catch { results = ex.tests.map((t) => ({ test: t.name, pass: false, error: 'test run crashed or timed out' })); }
      const passed = results.filter((r) => r.pass).length;
      resolve({
        submissionId: submission.id, studentId: submission.studentId, groupId: submission.groupId,
        exerciseId: ex.id, time: submission.time, results, passed, total: ex.tests.length,
      });
    });
    child.stdin.end(JSON.stringify({ code: submission.code, fnName: ex.fnName, tests: ex.tests }));
  });
}

/** model_1 assign: classify chat messages into collaboration categories. Categories are enforced in code. */
export async function assignMessageCategories(messages, state) {
  if (!messages.length) return {};
  const name = (id) => state.students.find((s) => s.id === id)?.name || id;
  const lines = messages.map((m) => `${m.id} | ${name(m.studentId)} (group ${m.groupId}): ${m.text}`).join('\n');
  const schema = {
    type: 'object',
    properties: {
      labels: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, category: { type: 'string', enum: COLLAB_CATEGORIES } },
          required: ['id', 'category'],
        },
      },
    },
    required: ['labels'],
  };
  const prompt =
    `Classify each student chat message from a programming class into exactly one collaboration category.\n` +
    `Categories:\n- help request: asks peers for help or says they are stuck\n- explanation: explains a concept or solution\n` +
    `- debugging discussion: discusses a specific error, failing test or bug\n- task coordination: divides work, plans, organises\n` +
    `- acknowledgement: short agreement, thanks, reactions\n- off-topic: unrelated to the exercise\n\n` +
    `Messages (id | sender (group): text):\n${lines}\n\nReturn {"labels":[{"id","category"}]} with one entry per message id.`;
  const ids = new Set(messages.map((m) => m.id));
  return callModel({
    role: 'model_1', step: 'P1 · model_1 assign → message_categories', task: 'assignMessageCategories',
    prompt, schema, input: { messages },
    validate: (out) => {
      const res = {};
      for (const l of out?.labels || []) if (ids.has(l.id) && COLLAB_CATEGORIES.includes(l.category)) res[l.id] = l.category;
      if (Object.keys(res).length < Math.ceil(ids.size * 0.5)) throw new Error('too few valid category labels');
      return res;
    },
  });
}

/** model_1 generate~: short summary of each group's recent discussion. */
export async function generateGroupDiscussionSummaries(groupIds, state) {
  if (!groupIds.length) return {};
  const name = (id) => state.students.find((s) => s.id === id)?.name || id;
  const blocks = groupIds.map((gid) => {
    const g = state.groups.find((x) => x.id === gid);
    const msgs = state.chat_messages.filter((m) => m.groupId === gid).slice(-20);
    const lines = msgs.map((m) => `  [${state.message_categories[m.id] || 'uncategorised'}] ${name(m.studentId)}: ${m.text}`).join('\n');
    return `Group ${gid} (${g?.name}):\n${lines}`;
  }).join('\n\n');
  const schema = {
    type: 'object',
    properties: { summaries: { type: 'array', items: { type: 'object', properties: { groupId: { type: 'string' }, summary: { type: 'string' } }, required: ['groupId', 'summary'] } } },
    required: ['summaries'],
  };
  const prompt =
    `For each student group below, write a short summary (1–2 sentences, max 40 words) of their recent discussion: ` +
    `what they are working on, whether they are stuck, and how they collaborate. Mention students by name only when relevant.\n\n${blocks}\n\n` +
    `Return {"summaries":[{"groupId","summary"}]} with one entry per group.`;
  const valid = new Set(groupIds);
  return callModel({
    role: 'model_1', step: 'P1 · model_1 generate~ → group_discussion_summaries', task: 'generateGroupDiscussionSummaries',
    prompt, schema, input: { groupIds, state },
    validate: (out) => {
      const res = {};
      for (const s of out?.summaries || []) if (valid.has(s.groupId) && typeof s.summary === 'string' && s.summary.trim()) res[s.groupId] = s.summary.trim().slice(0, 400);
      if (!Object.keys(res).length) throw new Error('no valid summaries');
      return res;
    },
  });
}

const mode = (arr) => {
  const c = {};
  for (const x of arr) c[x] = (c[x] || 0) + 1;
  let best = 'none'; let n = 0;
  for (const [k, v] of Object.entries(c)) if (v > n) { best = k; n = v; }
  return best;
};

/** tool_3 compose: combine test results, categories, summaries and topics into live metrics (tabular). */
export function composeLiveMetrics(state) {
  const t = now(state);
  const recentFrom = t - 5 * MIN;
  const students = state.students.map((s) => {
    const subs = state.code_submissions.filter((x) => x.studentId === s.id);
    const results = state.test_results.filter((r) => r.studentId === s.id);
    const bestByEx = {};
    const latestByEx = {};
    for (const r of results) {
      bestByEx[r.exerciseId] = Math.max(bestByEx[r.exerciseId] || 0, r.passed);
      if (!latestByEx[r.exerciseId] || latestByEx[r.exerciseId].time <= r.time) latestByEx[r.exerciseId] = r;
    }
    const passedTotal = EXERCISES.reduce((n, e) => n + (bestByEx[e.id] || 0), 0);
    const current = EXERCISES.find((e) => (bestByEx[e.id] || 0) < e.tests.length) || null;
    const latest = current ? latestByEx[current.id] : null;
    const failing = latest ? latest.results.filter((r) => !r.pass) : [];
    const msgs = state.chat_messages.filter((m) => m.studentId === s.id);
    const recent = msgs.filter((m) => m.time >= recentFrom);
    const lastSub = subs.length ? subs[subs.length - 1].time : null;
    const lastAny = Math.max(lastSub ?? -Infinity, msgs.length ? msgs[msgs.length - 1].time : -Infinity);
    const cats = recent.map((m) => state.message_categories[m.id]).filter(Boolean);
    return {
      id: s.id, name: s.name, group: s.groupId, scope: 'student',
      progress: +(passedTotal / TOTAL_TESTS).toFixed(3),
      exercise_progress: current ? +((bestByEx[current.id] || 0) / current.tests.length).toFixed(3) : 1,
      current_exercise: current ? current.title : 'all done',
      code_issue: current ? (latest ? (failing[0] ? `${current.fnName}: ${failing[0].test}` : 'none') : 'not started') : 'none',
      failing_tests: failing.length,
      attempts_on_exercise: current ? subs.filter((x) => x.exerciseId === current.id).length : 0,
      submissions: subs.length,
      minutes_since_submission: lastSub === null ? +(t / MIN).toFixed(1) : +((t - lastSub) / MIN).toFixed(1),
      messages_recent: recent.length,
      messages_total: msgs.length,
      dominant_category: cats.length ? mode(cats) : 'none',
      help_requests: msgs.filter((m) => state.message_categories[m.id] === 'help request').length,
      idle_minutes: Number.isFinite(lastAny) ? +((t - lastAny) / MIN).toFixed(1) : +(t / MIN).toFixed(1),
    };
  });
  const latestTopic = (gid) => {
    const convs = state.conversations.filter((c) => c.groupId === gid && state.conversation_topics[c.id]);
    return convs.length ? state.conversation_topics[convs[convs.length - 1].id] : 'unassigned';
  };
  const groups = state.groups.map((g) => {
    const rows = students.filter((s) => s.group === g.id);
    const progress = rows.map((r) => r.progress);
    const recent = state.chat_messages.filter((m) => m.groupId === g.id && m.time >= recentFrom);
    const cats = recent.map((m) => state.message_categories[m.id]).filter(Boolean);
    return {
      id: g.id, name: g.name, scope: 'group',
      avg_progress: +(progress.reduce((a, b) => a + b, 0) / Math.max(1, progress.length)).toFixed(3),
      min_progress: progress.length ? Math.min(...progress) : 0,
      progress_gap: progress.length ? +(Math.max(...progress) - Math.min(...progress)).toFixed(3) : 0,
      messages_recent: recent.length,
      participating_members: new Set(recent.map((m) => m.studentId)).size,
      members: g.members.length,
      topic: latestTopic(g.id),
      dominant_category: cats.length ? mode(cats) : 'none',
      off_topic_ratio: cats.length ? +(cats.filter((c) => c === 'off-topic').length / cats.length).toFixed(2) : 0,
      struggling_members: rows.filter((r) => r.attempts_on_exercise >= 3 && r.exercise_progress < 0.5).length,
      help_requests: cats.filter((c) => c === 'help request').length,
      summary: state.group_discussion_summaries[g.id]?.text || '',
    };
  });
  return { time: t, students, groups };
}

/** Runs the model part of process 1 for messages not yet categorised. */
export async function runAnalysisCycle(state, log = () => {}) {
  if (state.analysis.running) return;
  const pending = state.chat_messages.filter((m) => !(m.id in state.message_categories)).slice(0, 60);
  if (!pending.length) return;
  state.analysis.running = true;
  try {
    const labels = await assignMessageCategories(pending, state);
    Object.assign(state.message_categories, labels);
    // anything the model skipped is retried next cycle; groups with new messages get a fresh summary
    const groupIds = [...new Set(pending.map((m) => m.groupId))];
    const summaries = await generateGroupDiscussionSummaries(groupIds, state);
    for (const [gid, text] of Object.entries(summaries)) state.group_discussion_summaries[gid] = { text, time: now(state) };
    state.analysis.error = null;
  } catch (e) {
    state.analysis.error = String(e.message || e);
    log(`analysis cycle failed: ${state.analysis.error}`);
  } finally {
    state.analysis.running = false;
    state.analysis.lastRun = now(state);
  }
}
