// Process 5: chat_messages + test_results + live_metrics + conversation_topics -> student_histories
//   -> identified_issues -> ranked_issues -> top_issues -> common_issue_summary + issue_attributes
//   -> historic_suggestions (see suggestions.js)
import { callModel } from './llm.js';
import { METRICS } from './state.js';
import { STUDENTS } from './sim.js';

export const TOP_K = 3;

/** [tool_3 compose] per-student history: timeline of submissions/results/messages + topics + metrics row. */
export function composeStudentHistories(state) {
  const topicOf = Object.fromEntries(state.conversation_topics.map((c) => [c.messageId, c.topic]));
  state.student_histories = Object.values(STUDENTS).map((st) => {
    const timeline = [
      ...state.test_results.filter((r) => r.studentId === st.id).map((r) => ({
        t: r.t, kind: 'submission', exerciseId: r.exerciseId, passed: r.passed, total: r.total,
        error: r.failures[0] ? `${r.failures[0].test}: ${r.failures[0].error}` : null,
      })),
      ...state.chat_messages.filter((m) => m.studentId === st.id).map((m) => ({ t: m.t, kind: 'message', text: m.text, topic: topicOf[m.id] || null })),
    ].sort((a, b) => a.t - b.t);
    const metrics = state.live_metrics.rows.find((r) => r.studentId === st.id) || null;
    const topics = [...new Set(timeline.filter((e) => e.topic).map((e) => e.topic))];
    return { studentId: st.id, name: st.name, groupId: st.groupId, metrics, topics, timeline };
  });
  return state.student_histories;
}

/** [model_1 evaluate]~ find learning / collaboration issues in each student history. */
export async function identifyIssues(state) {
  const hist = state.student_histories;
  const fmt = (h) => `### ${h.studentId} (${h.name}, ${h.groupId})\nmetrics: ${JSON.stringify(pick(h.metrics))}\ntopics: ${h.topics.join(', ') || '-'}\n${h.timeline.map((e) => e.kind === 'submission' ? `[${e.t}m] submit ${e.exerciseId} ${e.passed}/${e.total}${e.error ? ` — ${e.error}` : ''}` : `[${e.t}m] says: ${e.text}`).join('\n')}`;
  const out = await callModel({
    role: 'model_1',
    system: 'You are a teaching assistant reviewing student activity histories from a programming class. Identify concrete issues a student had (misconceptions, repeated errors, disengagement, frustration, unproductive collaboration). Use short, reusable issue names so the same issue across students gets the same name (e.g. "negative modulo misconception"). Severity: 1 minor, 2 moderate, 3 serious. Students without issues get none. In evidence, refer to students by name or they/them. Return JSON only.',
    prompt: hist.map(fmt).join('\n\n'),
    schema: {
      type: 'object',
      properties: { issues: { type: 'array', items: { type: 'object', properties: { studentId: { type: 'string' }, issue: { type: 'string' }, evidence: { type: 'string' }, severity: { type: 'integer', minimum: 1, maximum: 3 } }, required: ['studentId', 'issue', 'evidence', 'severity'] } } },
      required: ['issues'],
    },
    mock: () => ({ issues: hist.filter((h) => h.metrics?.failedSubmissions > 1).map((h) => ({ studentId: h.studentId, issue: 'repeated failing submissions', evidence: `${h.metrics.failedSubmissions} failed submissions`, severity: 2 })) }),
  });
  state.identified_issues = (out.issues || [])
    .filter((i) => STUDENTS[i.studentId] && i.issue?.trim())
    .map((i) => ({ ...i, issue: i.issue.trim(), severity: Math.min(3, Math.max(1, Math.round(i.severity) || 1)) }));
  return state.identified_issues;
}

/** [model_1 evaluate]~ merge equivalent issues and rank them by how common and severe they are. */
export async function rankIssues(state) {
  const issues = state.identified_issues;
  if (!issues.length) { state.ranked_issues = []; return []; }
  const out = await callModel({
    role: 'model_1',
    system: 'You rank issues found in a programming class so the instructor knows which to watch for. Merge issues that mean the same thing, list the affected student ids, and give a score in [0,1] reflecting prevalence and severity (higher = more important). Return JSON only, sorted by score descending.',
    prompt: issues.map((i) => `- ${i.studentId}: "${i.issue}" (severity ${i.severity}) — ${i.evidence}`).join('\n'),
    schema: {
      type: 'object',
      properties: { ranked: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, students: { type: 'array', items: { type: 'string' } }, score: { type: 'number' }, rationale: { type: 'string' } }, required: ['issue', 'students', 'score', 'rationale'] } } },
      required: ['ranked'],
    },
    mock: () => {
      const by = {};
      for (const i of issues) (by[i.issue] ||= []).push(i.studentId);
      return { ranked: Object.entries(by).map(([issue, students]) => ({ issue, students, score: students.length / 12, rationale: `${students.length} students` })) };
    },
  });
  state.ranked_issues = (out.ranked || [])
    .map((r) => ({ ...r, students: [...new Set((r.students || []).filter((s) => STUDENTS[s]))], score: Math.min(1, Math.max(0, Number(r.score) || 0)) }))
    .filter((r) => r.issue?.trim())
    .sort((a, b) => b.score - a.score);
  return state.ranked_issues;
}

/** [tool_3 select] keep the top-k ranked issues. */
export function selectTopIssues(state, k = TOP_K) {
  state.top_issues = state.ranked_issues.slice(0, k);
  return state.top_issues;
}

/** [model_1 generate]~ summarise the common issues for the instructor. */
export async function summarizeCommonIssues(state) {
  if (!state.top_issues.length) { state.common_issue_summary = null; return null; }
  const out = await callModel({
    role: 'model_1',
    system: 'Write a short paragraph (2-4 sentences) for an instructor summarising the most common issues in their programming class so far, naming affected students and what to watch for. Refer to students by name or with they/them; never guess pronouns. Return JSON only.',
    prompt: state.top_issues.map((r, i) => `${i + 1}. ${r.issue} — students: ${r.students.join(', ')} — ${r.rationale}`).join('\n'),
    schema: { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] },
    mock: () => ({ summary: `Most common: ${state.top_issues.map((r) => r.issue).join('; ')}.` }),
  });
  state.common_issue_summary = { text: String(out.summary || '').trim(), t: state.clock.t };
  return state.common_issue_summary;
}

/** [model_1 assign] map each top issue to the live metric that would detect it (fixed set). */
export async function assignIssueAttributes(state) {
  const keys = Object.keys(METRICS);
  if (!state.top_issues.length) { state.issue_attributes = []; return []; }
  const out = await callModel({
    role: 'model_1',
    system: `For each issue choose the ONE live metric that best detects it while class is running. Metrics:\n${keys.map((k) => `- ${k}: ${METRICS[k].label}`).join('\n')}\nReturn JSON only.`,
    prompt: `${state.common_issue_summary?.text || ''}\n\nIssues:\n${state.top_issues.map((r) => `- ${r.issue}`).join('\n')}`,
    schema: {
      type: 'object',
      properties: { attributes: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, attribute: { type: 'string', enum: keys } }, required: ['issue', 'attribute'] } } },
      required: ['attributes'],
    },
    mock: () => ({ attributes: state.top_issues.map((r) => ({ issue: r.issue, attribute: 'failedSubmissions' })) }),
  });
  state.issue_attributes = state.top_issues.map((r, i) => {
    const list = out.attributes || [];
    const a = [list.find((x) => x.issue === r.issue), list[i]].find((x) => x && keys.includes(x.attribute));
    return { issue: r.issue, attribute: a ? a.attribute : 'failedSubmissions' };
  });
  return state.issue_attributes;
}

function pick(m) {
  if (!m) return null;
  const { student, groupId, lastError, studentId, ...rest } = m;
  return rest;
}
