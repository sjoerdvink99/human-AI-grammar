// Process 5 — Recommend Notifications from Historical Activity
// chat_messages + test_results + live_metrics + conversation_topics -> [tool_3 compose] -> student_histories
// -> [model_1 evaluate]~ -> identified_issues -> [model_1 evaluate]~ -> ranked_issues -> [tool_3 select] -> top_issues
// -> [model_1 generate]~ -> common_issue_summary -> [model_1 assign] -> issue_attributes -> [tool_3 compose] -> historic_suggestions
import { ATTRIBUTES, attrDef } from './attributes.js';
import { exerciseById } from './exercises.js';
import { callModel } from './llm.js';
import { autoName } from './notifications.js';
import { MIN, uid } from './state.js';

const fmtMin = (ms) => `${(ms / MIN).toFixed(1)}m`;

/** tool_3 compose: activity history per student or per group. */
export function composeStudentHistories(state, scope) {
  const snaps = [...state.metrics_history, state.live_metrics];
  const step = Math.max(1, Math.floor(snaps.length / 8));
  const sampled = snaps.filter((_, i) => i % step === 0 || i === snaps.length - 1);
  const rows = scope === 'group' ? state.live_metrics.groups : state.live_metrics.students;
  const keys = ATTRIBUTES[scope].map((a) => a.key);
  return rows.map((r) => {
    const memberIds = scope === 'group' ? state.groups.find((g) => g.id === r.id)?.members || [] : [r.id];
    const timeline = sampled.map((s) => {
      const row = (scope === 'group' ? s.groups : s.students).find((x) => x.id === r.id);
      return row ? { t: fmtMin(s.time), ...Object.fromEntries(keys.map((k) => [k, row[k]])) } : null;
    }).filter(Boolean);
    const tests = state.test_results.filter((t) => memberIds.includes(t.studentId)).slice(-8).map((t) => ({
      t: fmtMin(t.time), student: state.students.find((s) => s.id === t.studentId)?.name, exercise: exerciseById(t.exerciseId)?.fnName,
      passed: `${t.passed}/${t.total}`, failing: t.results.filter((x) => !x.pass).map((x) => x.test),
    }));
    const msgs = state.chat_messages.filter((m) => (scope === 'group' ? m.groupId === r.id : m.studentId === r.id)).slice(-10).map((m) => ({
      t: fmtMin(m.time), from: state.students.find((s) => s.id === m.studentId)?.name, category: state.message_categories[m.id] || 'uncategorised', text: m.text,
    }));
    const groupId = scope === 'group' ? r.id : r.group;
    const topics = [...new Set(state.conversations.filter((c) => c.groupId === groupId).map((c) => state.conversation_topics[c.id]).filter(Boolean))];
    return { entityId: r.id, scope, name: r.name, current: Object.fromEntries(keys.map((k) => [k, r[k]])), timeline, tests, messages: msgs, topics };
  });
}

const issueSchema = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          entityId: { type: 'string' },
          issues: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: ['learning', 'communication'] }, description: { type: 'string' }, evidence: { type: 'string' } }, required: ['type', 'description'] } },
        },
        required: ['entityId', 'issues'],
      },
    },
  },
  required: ['entities'],
};

/** model_1 evaluate~: identify learning and communication problems in each history. */
export async function identifyIssues(histories) {
  const ids = new Set(histories.map((h) => h.entityId));
  const prompt =
    `You review activity histories of ${histories[0]?.scope === 'group' ? 'student groups' : 'students'} in a live programming class ` +
    `(4 JavaScript exercises with unit tests; groups chat while working).\n` +
    `For each entity, list its learning problems (e.g. repeated failing tests, no progress, stuck on one bug, no submissions) and ` +
    `communication problems (e.g. silent member, off-topic, unanswered help requests, unequal participation). ` +
    `Give an empty list when there is no problem. Ground every issue in evidence from the history.\n\n` +
    `Histories (JSON):\n${JSON.stringify(histories)}\n\nReturn {"entities":[{"entityId","issues":[{"type","description","evidence"}]}]}.`;
  return callModel({
    role: 'model_1', step: 'P5 · model_1 evaluate~ → identified_issues', task: 'identifyIssues', prompt, schema: issueSchema, input: { histories },
    validate: (out) => {
      const res = (out?.entities || []).filter((e) => ids.has(e.entityId)).map((e) => ({
        entityId: e.entityId,
        name: histories.find((h) => h.entityId === e.entityId).name,
        issues: (e.issues || []).filter((i) => i.description).map((i) => ({ type: i.type === 'communication' ? 'communication' : 'learning', description: String(i.description), evidence: String(i.evidence || '') })),
      }));
      if (!res.length) throw new Error('no issues returned for known entities');
      return res;
    },
  });
}

/** model_1 evaluate~: rank the identified problems by seriousness. */
export async function rankIssues(identified) {
  const withIssues = identified.filter((e) => e.issues.length);
  if (!withIssues.length) return [];
  const ids = new Set(withIssues.map((e) => e.entityId));
  const schema = {
    type: 'object',
    properties: { ranking: { type: 'array', items: { type: 'object', properties: { entityId: { type: 'string' }, seriousness: { type: 'number' }, rationale: { type: 'string' } }, required: ['entityId', 'seriousness', 'rationale'] } } },
    required: ['ranking'],
  };
  const prompt =
    `An instructor has limited time during a live programming class. Rank these cases by how seriously they need the instructor's attention ` +
    `(seriousness 1–10; 10 = intervene now). Consider how long a problem persists, whether learning is blocked, and whether peers can help.\n\n` +
    `Cases (JSON):\n${JSON.stringify(withIssues)}\n\nReturn {"ranking":[{"entityId","seriousness","rationale"}]} ordered from most to least serious, one entry per case.`;
  return callModel({
    role: 'model_1', step: 'P5 · model_1 evaluate~ → ranked_issues', task: 'rankIssues', prompt, schema, input: { withIssues },
    validate: (out) => {
      const seen = new Set();
      const res = [];
      for (const r of out?.ranking || []) {
        if (!ids.has(r.entityId) || seen.has(r.entityId)) continue;
        seen.add(r.entityId);
        const e = withIssues.find((x) => x.entityId === r.entityId);
        res.push({ entityId: r.entityId, name: e.name, seriousness: Math.max(1, Math.min(10, Number(r.seriousness) || 1)), rationale: String(r.rationale || ''), issues: e.issues });
      }
      if (!res.length) throw new Error('empty ranking');
      return res.sort((a, b) => b.seriousness - a.seriousness);
    },
  });
}

/** tool_3 select: the five most concerning cases. */
export const selectTopIssues = (ranked, n = 5) => [...ranked].sort((a, b) => b.seriousness - a.seriousness).slice(0, n);

/** model_1 generate~: summary of the problems the top cases share. */
export async function summarizeCommonIssues(top) {
  const schema = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] };
  const prompt =
    `These are the most concerning cases in a live programming class:\n${JSON.stringify(top)}\n\n` +
    `Write a short summary (2–3 sentences) of the problems these cases have in common, for the instructor. Return {"summary"}.`;
  return callModel({
    role: 'model_1', step: 'P5 · model_1 generate~ → common_issue_summary', task: 'summarizeCommonIssues', prompt, schema, input: { top },
    validate: (out) => { const s = String(out?.summary || '').trim(); if (!s) throw new Error('empty summary'); return s.slice(0, 800); },
  });
}

/** model_1 assign: pick the activity attributes relevant to the common problems (restricted to the catalog). */
export async function assignIssueAttributes(summary, scope) {
  const catalog = ATTRIBUTES[scope];
  const keys = catalog.map((a) => a.key);
  const schema = { type: 'object', properties: { attributes: { type: 'array', items: { type: 'string', enum: keys }, minItems: 1, maxItems: 3 } }, required: ['attributes'] };
  const prompt =
    `Common problem summary:\n${summary}\n\nAvailable ${scope} activity attributes:\n${catalog.map((a) => `- ${a.key}: ${a.desc}`).join('\n')}\n\n` +
    `Choose the 1–3 attributes that best let an instructor monitor this problem. Return {"attributes":[...keys]}.`;
  return callModel({
    role: 'model_1', step: 'P5 · model_1 assign → issue_attributes', task: 'assignIssueAttributes', prompt, schema, input: { summary, scope },
    validate: (out) => {
      const res = [...new Set((out?.attributes || []).filter((k) => keys.includes(k)))].slice(0, 3);
      if (!res.length) throw new Error('no valid attributes');
      return res;
    },
  });
}

/** tool_3 compose: calculate criteria for suggested trackers and alerts from the top cases' values. */
export function composeHistoricSuggestions({ scope, top, attributes, summary, liveMetrics }) {
  const rows = scope === 'group' ? liveMetrics.groups : liveMetrics.students;
  const topRows = top.map((t) => rows.find((r) => r.id === t.entityId)).filter(Boolean);
  if (!topRows.length) return [];
  const conditions = [];
  for (const key of attributes) {
    const def = attrDef(scope, key);
    const vals = topRows.map((r) => r[key]);
    if (def.type === 'numeric') {
      const nums = vals.map(Number);
      const topMean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const allMean = rows.reduce((a, r) => a + Number(r[key] || 0), 0) / Math.max(1, rows.length);
      const step = def.max <= 1 ? 0.05 : 1;
      if (topMean <= allMean) conditions.push({ attribute: key, op: '<=', value: +(Math.ceil(Math.max(...nums) / step - 1e-9) * step).toFixed(2) });
      else conditions.push({ attribute: key, op: '>=', value: +(Math.floor(Math.min(...nums) / step + 1e-9) * step).toFixed(2) });
    } else {
      const counts = {};
      vals.forEach((v) => (counts[v] = (counts[v] || 0) + 1));
      const [modeVal] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      if (!['none', 'unassigned', 'not started'].includes(modeVal)) conditions.push({ attribute: key, op: '==', value: modeVal });
    }
  }
  const base = { scope, source: 'history', rationale: summary };
  const out = [];
  if (conditions.length) {
    out.push({ ...base, kind: 'alert', conditions, trigger: { type: 'count', minCount: Math.max(2, Math.ceil(topRows.length / 2)) } });
    out.push({ ...base, kind: 'alert', conditions, trigger: { type: 'duration', minutes: 5 } });
    out.push({ ...base, kind: 'tracker', groupBy: null, conditions, chart: 'line' });
  }
  for (const key of attributes) out.push({ ...base, kind: 'tracker', groupBy: key, conditions: [], chart: 'bar' });
  return out.map((s) => ({ ...s, id: uid('s'), name: autoName(s) }));
}

/** Runs process 5 end to end, recording every intermediate representation for display. */
export async function runHistoricRecommendation(state, scope, log = () => {}) {
  if (state.recommendation?.status === 'running') return state.recommendation;
  const rec = { status: 'running', scope, stage: 'compose histories', started: state.clock.sessionMs };
  state.recommendation = rec;
  try {
    rec.student_histories = composeStudentHistories(state, scope);
    rec.stage = 'identify issues';
    rec.identified_issues = await identifyIssues(rec.student_histories);
    rec.stage = 'rank issues';
    rec.ranked_issues = await rankIssues(rec.identified_issues);
    rec.top_issues = selectTopIssues(rec.ranked_issues);
    if (!rec.top_issues.length) {
      rec.common_issue_summary = 'No learning or communication problems were identified.';
      rec.issue_attributes = [];
      state.historic_suggestions = [];
    } else {
      rec.stage = 'summarize common issues';
      rec.common_issue_summary = await summarizeCommonIssues(rec.top_issues);
      rec.stage = 'assign attributes';
      rec.issue_attributes = await assignIssueAttributes(rec.common_issue_summary, scope);
      state.historic_suggestions = composeHistoricSuggestions({ scope, top: rec.top_issues, attributes: rec.issue_attributes, summary: rec.common_issue_summary, liveMetrics: state.live_metrics });
    }
    rec.status = 'done'; rec.stage = 'done';
  } catch (e) {
    rec.status = 'error'; rec.error = String(e.message || e);
    log(`historic recommendation failed: ${rec.error}`);
  }
  return rec;
}
