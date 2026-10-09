// Process 6/7 [tool_3 execute]: notification configuration -> active / manual notifications
// Process 8 [tool_3 extract]: notifications + live_metrics + student_histories -> tracker_counts
// Process 9 [tool_3 evaluate]: notifications + live_metrics + student_histories -> alert_matches
import { METRICS } from './state.js';
import { STUDENTS, GROUPS } from './sim.js';

const KINDS = ['alert', 'tracker', 'both'];
const OPS = ['>=', '<=', '>', '<', '=='];
let seq = 0;

export function validateConfig(c) {
  const errors = [];
  if (!c || typeof c !== 'object') return ['configuration missing'];
  if (!String(c.name || '').trim()) errors.push('name is required');
  if (!KINDS.includes(c.kind)) errors.push(`kind must be one of ${KINDS.join(', ')}`);
  if (!METRICS[c.metric]) errors.push('unknown metric');
  if (!OPS.includes(c.op)) errors.push('unknown operator');
  if (!Number.isFinite(Number(c.threshold))) errors.push('threshold must be a number');
  if (!(c.scope === 'all' || STUDENTS[c.scope] || GROUPS.some((g) => g.id === c.scope))) errors.push('unknown scope');
  return errors;
}

function execute(state, list, config, origin, extra = {}) {
  const errors = validateConfig(config);
  if (errors.length) { const e = new Error(errors.join('; ')); e.status = 400; throw e; }
  const n = {
    id: `n${++seq}`,
    name: String(config.name).trim(),
    kind: config.kind, scope: config.scope, metric: config.metric, op: config.op, threshold: Number(config.threshold),
    origin, createdAt: state.clock.t, ...extra,
  };
  state[list].push(n);
  evaluateAlerts(state);
  extractTrackerCounts(state);
  return n;
}

/** Process 6: notification_configuration (edited from a selected suggestion) -> active_notifications */
export function activateNotification(state, config, suggestionId) {
  return execute(state, 'active_notifications', config, 'suggestion', { suggestionId });
}
/** Process 7: manual_notification_configuration -> manual_notifications */
export function createManualNotification(state, config) {
  return execute(state, 'manual_notifications', config, 'manual');
}
export function removeNotification(state, id) {
  for (const list of ['active_notifications', 'manual_notifications']) state[list] = state[list].filter((n) => n.id !== id);
}

export const allNotifications = (s) => [...s.active_notifications, ...s.manual_notifications];

function inScope(n, row) { return n.scope === 'all' || n.scope === row.studentId || n.scope === row.groupId; }
function test(op, a, b) {
  switch (op) { case '>=': return a >= b; case '<=': return a <= b; case '>': return a > b; case '<': return a < b; default: return a === b; }
}
export function matchingStudents(n, rows) {
  return rows.filter((r) => inScope(n, r) && test(n.op, Number(r[n.metric]), n.threshold));
}

/** Process 8: count matching students per notification, one row per simulated minute. */
export function extractTrackerCounts(state) {
  const notes = allNotifications(state);
  const rows = state.live_metrics.rows;
  const t = Math.floor(state.clock.t);
  const tc = state.tracker_counts;
  tc.notificationIds = notes.map((n) => n.id);
  const entry = { t, counts: {}, students: {} };
  for (const n of notes) {
    const m = matchingStudents(n, rows);
    entry.counts[n.id] = m.length;
    entry.students[n.id] = m.map((r) => r.studentId);
  }
  const last = tc.rows[tc.rows.length - 1];
  if (last && last.t === t) tc.rows[tc.rows.length - 1] = entry; // latest value within a minute wins
  else tc.rows.push(entry);
  return tc;
}

/** Process 9: newly matching (notification, student) pairs become alert matches. */
export function evaluateAlerts(state) {
  const rows = state.live_metrics.rows;
  const hist = Object.fromEntries(state.student_histories.map((h) => [h.studentId, h]));
  state._alertOpen ||= {};
  const fresh = [];
  for (const n of allNotifications(state).filter((x) => x.kind !== 'tracker')) {
    const now = new Set(matchingStudents(n, rows).map((r) => r.studentId));
    for (const sid of now) {
      const key = `${n.id}|${sid}`;
      if (state._alertOpen[key]) continue;
      state._alertOpen[key] = true;
      const row = rows.find((r) => r.studentId === sid);
      const h = hist[sid];
      const lastEvent = h?.timeline?.[h.timeline.length - 1];
      const m = {
        id: `a${state.alert_matches.length + 1}`,
        notificationId: n.id, notificationName: n.name, studentId: sid, groupId: row.groupId,
        t: state.clock.t, metric: n.metric, value: row[n.metric],
        context: row.lastError || (lastEvent?.text ?? null),
      };
      state.alert_matches.push(m);
      fresh.push(m);
    }
    for (const key of Object.keys(state._alertOpen)) {
      const [nid, sid] = key.split('|');
      if (nid === n.id && !now.has(sid)) delete state._alertOpen[key];
    }
  }
  return fresh;
}
