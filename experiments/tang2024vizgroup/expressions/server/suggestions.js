// Notification suggestions.
//   Process 4 [tool_3 compose]: interaction_focus + live_metrics -> interaction_suggestions
//   Process 5 [tool_3 compose]: common_issue_summary + issue_attributes -> historic_suggestions
import { METRICS } from './state.js';
import { STUDENTS, GROUPS } from './sim.js';

let seq = 0;
const nextId = (p) => `${p}${++seq}`;

function scopeLabel(scope) {
  if (scope === 'all') return 'any student';
  if (STUDENTS[scope]) return STUDENTS[scope].name;
  const g = GROUPS.find((x) => x.id === scope);
  return g ? `anyone in ${g.name}` : scope;
}

export function describeConfig(c) {
  return `${scopeLabel(c.scope)}: ${METRICS[c.metric]?.label || c.metric} ${c.op} ${c.threshold}`;
}

function suggestion(source, title, rationale, config) {
  return { id: nextId(source === 'interaction' ? 'is' : 'hs'), source, title, rationale, config: { ...config, name: config.name || title } };
}

/** Threshold just past `value` in the concerning direction, but no laxer than the metric default. */
function thresholdFor(metric, value) {
  const m = METRICS[metric];
  if (m.dir === 'high') return { op: '>=', threshold: Math.max(m.default, Math.ceil(Number(value) || 0)) };
  return { op: '<=', threshold: metric === 'passRate' ? Math.min(m.default, Number(value) || 0) : m.default };
}

/** Process 4. focus: {entityType:'student'|'group', entityId, metric, value} */
export function composeInteractionSuggestions(state, focus) {
  if (!METRICS[focus.metric]) throw new Error(`unknown metric ${focus.metric}`);
  const rows = state.live_metrics.rows;
  const m = METRICS[focus.metric];
  const value = focus.value ?? (focus.entityType === 'student' ? rows.find((r) => r.studentId === focus.entityId)?.[focus.metric] : null);
  const { op, threshold } = thresholdFor(focus.metric, value);
  const out = [];
  const scope = focus.entityType === 'student' || focus.entityType === 'group' ? focus.entityId : 'all';
  if (scope !== 'all') {
    out.push(suggestion('interaction', `Watch ${scopeLabel(scope)}: ${m.label} ${op} ${threshold}`,
      `You selected ${m.label} = ${value ?? '–'} for ${scopeLabel(scope)}.`, { kind: 'alert', scope, metric: focus.metric, op, threshold }));
  }
  const matching = rows.filter((r) => (op === '>=' ? r[focus.metric] >= threshold : r[focus.metric] <= threshold));
  out.push(suggestion('interaction', `Alert when any student: ${m.label} ${op} ${threshold}`,
    `${matching.length} of ${rows.length} students currently match.`, { kind: 'alert', scope: 'all', metric: focus.metric, op, threshold }));
  out.push(suggestion('interaction', `Track students with ${m.label} ${op} ${threshold}`,
    'Count matching students over the session.', { kind: 'tracker', scope: 'all', metric: focus.metric, op, threshold }));
  if (focus.entityType === 'student') {
    const g = STUDENTS[focus.entityId]?.groupId;
    if (g) out.push(suggestion('interaction', `Alert on ${scopeLabel(g)}: ${m.label} ${op} ${threshold}`,
      'Same rule for the selected student\'s group.', { kind: 'alert', scope: g, metric: focus.metric, op, threshold }));
  }
  state.interaction_focus = { ...focus, value };
  state.interaction_suggestions = out;
  return out;
}

/** Process 5 final step. */
export function composeHistoricSuggestions(state) {
  const top = Object.fromEntries(state.top_issues.map((r) => [r.issue, r]));
  state.historic_suggestions = state.issue_attributes.map(({ issue, attribute }) => {
    const m = METRICS[attribute];
    const { op, threshold } = thresholdFor(attribute, m.default);
    const n = top[issue]?.students.length ?? 0;
    return suggestion('historic', `${issue}: alert when ${m.label} ${op} ${threshold}`,
      `Seen in ${n} student${n === 1 ? '' : 's'} so far (score ${(top[issue]?.score ?? 0).toFixed(2)}).`,
      { kind: 'both', scope: 'all', metric: attribute, op, threshold, name: issue });
  });
  return state.historic_suggestions;
}
