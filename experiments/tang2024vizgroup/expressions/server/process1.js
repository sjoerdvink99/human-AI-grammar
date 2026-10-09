// Process 1: code_submissions + chat_messages -> test_results -> message_categories
//            -> group_discussion_summaries -> live_metrics
import { runTests, exerciseById } from './exercises.js';
import { callModel } from './llm.js';
import { MESSAGE_CATEGORIES, METRICS } from './state.js';
import { GROUPS, STUDENTS } from './sim.js';

/** [tool_1 execute] run every submission that has no test result yet. */
export function executeSubmissions(state) {
  const done = new Set(state.test_results.map((r) => r.submissionId));
  const fresh = state.code_submissions.filter((s) => !done.has(s.id)).map(runTests);
  state.test_results.push(...fresh);
  return fresh;
}

/** [model_1 assign] label each uncategorised chat message with one category from a fixed set. */
export async function assignMessageCategories(state) {
  const labelled = new Set(state.message_categories.map((c) => c.messageId));
  const pending = state.chat_messages.filter((m) => !labelled.has(m.id));
  if (!pending.length) return [];
  // Context: the preceding state is test_results + chat_messages.
  const latestResult = latestResultByStudent(state.test_results);
  const lines = pending.map((m) => {
    const r = latestResult[m.studentId];
    const tr = r ? ` [latest tests: ${r.passed}/${r.total} on ${r.exerciseId}]` : '';
    return `${m.id} | ${STUDENTS[m.studentId].name}${tr}: ${m.text}`;
  });
  const out = await callModel({
    role: 'model_1',
    system: 'You label chat messages from students working in small groups on programming exercises. Assign exactly one category per message. Categories: question (asks for help or information), help_offer (explains or suggests a fix to a peer), debugging (reports an error or failing test of their own), code_discussion (talks about approach or code without an error), coordination (organising the group/work), social (friendly chat related to the session), off_topic (unrelated to the work), frustration (expresses giving up, annoyance, boredom). Return JSON only.',
    prompt: `Label these messages (format: id | author [latest test result]: text).\n\n${lines.join('\n')}`,
    schema: {
      type: 'object',
      properties: { labels: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, category: { type: 'string', enum: MESSAGE_CATEGORIES } }, required: ['id', 'category'] } } },
      required: ['labels'],
    },
    mock: () => ({ labels: pending.map((m) => ({ id: m.id, category: mockCategory(m.text) })) }),
  });
  const ids = new Set(pending.map((m) => m.id));
  const valid = (out.labels || []).filter((l) => ids.has(l.id) && MESSAGE_CATEGORIES.includes(l.category));
  const seen = new Set();
  for (const l of valid) {
    if (seen.has(l.id)) continue;
    seen.add(l.id);
    state.message_categories.push({ messageId: l.id, category: l.category });
  }
  return valid;
}

/** [model_1 generate]~ summarise the discussion of each group whose chat changed since its last summary. */
export async function generateGroupSummaries(state, { groupIds, force = false } = {}) {
  const cat = Object.fromEntries(state.message_categories.map((c) => [c.messageId, c.category]));
  const latestResult = latestResultByStudent(state.test_results);
  const targets = GROUPS.filter((g) => {
    if (groupIds && !groupIds.includes(g.id)) return false;
    const msgs = state.chat_messages.filter((m) => m.groupId === g.id);
    if (!msgs.length) return false;
    const prev = state.group_discussion_summaries.find((s) => s.groupId === g.id);
    return force || !prev || prev.basedOn !== msgs.length;
  });
  if (!targets.length) return [];
  const blocks = targets.map((g) => {
    const msgs = state.chat_messages.filter((m) => m.groupId === g.id);
    const progress = g.students.map((s) => {
      const r = latestResult[s];
      return `${STUDENTS[s].name}: ${r ? `${exerciseById[r.exerciseId].title} ${r.passed}/${r.total} tests${r.failures[0] ? ` (fails: ${r.failures[0].test} — ${r.failures[0].error})` : ''}` : 'no submissions'}`;
    });
    return `## ${g.id}\nProgress: ${progress.join('; ')}\nChat:\n${msgs.map((m) => `[${m.t.toFixed(0)}m] ${STUDENTS[m.studentId].name} (${cat[m.id] || 'unlabelled'}): ${m.text}`).join('\n')}`;
  });
  const out = await callModel({
    role: 'model_1',
    system: 'You help an instructor monitor student groups in a live programming class. For each group write a 1-3 sentence summary of what the group is discussing, where they are stuck, and how well they collaborate. Be concrete (name exercises, errors, students). Refer to students by name or with they/them; never guess pronouns. Return JSON only.',
    prompt: blocks.join('\n\n'),
    schema: {
      type: 'object',
      properties: { summaries: { type: 'array', items: { type: 'object', properties: { groupId: { type: 'string' }, summary: { type: 'string' } }, required: ['groupId', 'summary'] } } },
      required: ['summaries'],
    },
    mock: () => ({ summaries: targets.map((g) => ({ groupId: g.id, summary: `${g.name} exchanged ${state.chat_messages.filter((m) => m.groupId === g.id).length} messages.` })) }),
  });
  const updated = [];
  for (const s of out.summaries || []) {
    const g = targets.find((x) => x.id === s.groupId);
    if (!g || !s.summary?.trim()) continue;
    const basedOn = state.chat_messages.filter((m) => m.groupId === g.id).length;
    const entry = { groupId: g.id, summary: s.summary.trim(), t: state.clock.t, basedOn };
    const i = state.group_discussion_summaries.findIndex((x) => x.groupId === g.id);
    if (i >= 0) state.group_discussion_summaries[i] = entry; else state.group_discussion_summaries.push(entry);
    updated.push(entry);
  }
  return updated;
}

/** [tool_3 compose] one live_metrics row per student at the current clock time. */
export function composeLiveMetrics(state) {
  const T = state.clock.t;
  const cat = Object.fromEntries(state.message_categories.map((c) => [c.messageId, c.category]));
  const rows = Object.values(STUDENTS).map((st) => {
    const subs = state.code_submissions.filter((s) => s.studentId === st.id);
    const results = state.test_results.filter((r) => r.studentId === st.id).sort((a, b) => a.t - b.t);
    const msgs = state.chat_messages.filter((m) => m.studentId === st.id);
    const last = results[results.length - 1];
    const solvedSet = new Set(results.filter((r) => r.passed === r.total).map((r) => r.exerciseId));
    let streak = 0;
    if (last && last.passed < last.total) {
      const sig = failureSignature(last);
      for (let i = results.length - 1; i >= 0 && failureSignature(results[i]) === sig; i--) streak++;
    }
    const lastSub = subs.length ? Math.max(...subs.map((s) => s.t)) : null;
    const lastAct = Math.max(lastSub ?? -Infinity, ...msgs.map((m) => m.t));
    const count = (c) => msgs.filter((m) => cat[m.id] === c).length;
    const row = {
      studentId: st.id,
      student: st.name,
      groupId: st.groupId,
      exercise: last ? last.exerciseId : null,
      submissions: subs.length,
      solved: solvedSet.size,
      failedSubmissions: results.filter((r) => r.passed < r.total).length,
      sameErrorStreak: streak,
      passRate: last ? round(last.passed / last.total) : 0,
      lastError: last && last.failures[0] ? `${last.failures[0].test}: ${last.failures[0].error}` : null,
      minutesSinceLastSubmission: round(T - (lastSub ?? 0)),
      minutesIdle: round(T - (Number.isFinite(lastAct) ? lastAct : 0)),
      messages: msgs.length,
      questions: count('question'),
      helpOffers: count('help_offer'),
      frustration: count('frustration'),
      offTopic: count('off_topic') + count('social'),
    };
    return row;
  });
  state.live_metrics = {
    t: T,
    columns: ['student', 'groupId', 'exercise', ...Object.keys(METRICS), 'lastError'],
    rows,
  };
  return state.live_metrics;
}

function failureSignature(r) { return r.passed === r.total ? 'pass' : `${r.exerciseId}|${r.failures.map((f) => f.test).join(',')}`; }
const round = (x) => Math.round(x * 100) / 100;
function latestResultByStudent(results) {
  const m = {};
  for (const r of results) if (!m[r.studentId] || m[r.studentId].t <= r.t) m[r.studentId] = r;
  return m;
}

export function mockCategory(text) {
  const t = text.toLowerCase();
  if (/give up|hate|frustrat|boring|whatever|ugh/.test(t)) return 'frustration';
  if (/match|party|food|brb|goal/.test(t)) return 'off_topic';
  if (/\?/.test(t)) return 'question';
  if (/error|fails|broken/.test(t)) return 'debugging';
  if (/try|use |need|check|filter|you have/.test(t)) return 'help_offer';
  if (/split the work|deal|lets|shall we|next/.test(t)) return 'coordination';
  if (/thanks|nice|ok|hi/.test(t)) return 'social';
  return 'code_discussion';
}
