// Notification records (trackers and alerts) and processes 6–9:
// P6/P7 [tool_3 execute] activateNotification; P8 [tool_3 extract] extractTrackerCounts; P9 [tool_3 evaluate] evaluateAlerts
import { ATTRIBUTES, OPS, attrDef, matchesAll } from './attributes.js';
import { MIN, uid } from './state.js';

/** Validates and normalises a notification configuration. Throws on invalid input. */
export function validateNotification(cfg) {
  const errors = [];
  const kind = cfg.kind;
  if (!['tracker', 'alert'].includes(kind)) errors.push('kind must be tracker or alert');
  const scope = cfg.scope;
  if (!ATTRIBUTES[scope]) errors.push('scope must be student or group');
  const conditions = (cfg.conditions || []).map((c) => {
    const def = attrDef(scope, c.attribute);
    if (!def) { errors.push(`unknown attribute ${c.attribute} for ${scope}`); return c; }
    if (!OPS.includes(c.op)) errors.push(`unknown operator ${c.op}`);
    if (def.type === 'numeric' && !['==', '!='].includes(c.op) && !Number.isFinite(Number(c.value))) errors.push(`${c.attribute} needs a numeric threshold`);
    if (def.type === 'categorical' && !['==', '!='].includes(c.op)) errors.push(`${c.attribute} is categorical: use == or !=`);
    return { attribute: c.attribute, op: c.op, value: def.type === 'numeric' && !['==', '!='].includes(c.op) ? Number(c.value) : c.value };
  });
  const out = {
    id: cfg.id || uid('n'),
    kind, scope, conditions,
    name: String(cfg.name || '').trim() || autoName({ kind, scope, conditions, groupBy: cfg.groupBy, trigger: cfg.trigger }),
    source: cfg.source || 'manual',
    rationale: cfg.rationale || '',
  };
  if (kind === 'tracker') {
    if (cfg.groupBy && !attrDef(scope, cfg.groupBy)) errors.push(`unknown groupBy attribute ${cfg.groupBy}`);
    out.groupBy = cfg.groupBy || null;
    out.chart = cfg.chart === 'line' ? 'line' : 'bar';
    if (!out.groupBy && !conditions.length) errors.push('a tracker needs an attribute to count by or at least one condition');
  }
  if (kind === 'alert') {
    const t = cfg.trigger || {};
    if (t.type === 'duration') {
      const minutes = Number(t.minutes);
      if (!(minutes > 0)) errors.push('duration alerts need minutes > 0');
      out.trigger = { type: 'duration', minutes };
    } else {
      const minCount = Number(t.minCount);
      if (!(minCount >= 1)) errors.push('count alerts need a count ≥ 1');
      out.trigger = { type: 'count', minCount: Math.round(minCount) };
    }
    if (!conditions.length) errors.push('an alert needs at least one condition');
  }
  if (errors.length) { const e = new Error(errors.join('; ')); e.status = 400; throw e; }
  return out;
}

const fmtCond = (scope, c) => `${attrDef(scope, c.attribute)?.label || c.attribute} ${c.op} ${c.value}`;
export function autoName({ kind, scope, conditions = [], groupBy, trigger }) {
  const who = scope === 'group' ? 'groups' : 'students';
  const conds = conditions.map((c) => fmtCond(scope, c)).join(' & ');
  if (kind === 'tracker') return groupBy ? `Track ${who} by ${attrDef(scope, groupBy)?.label || groupBy}${conds ? ` (${conds})` : ''}` : `Track ${who} with ${conds}`;
  if (trigger?.type === 'duration') return `Alert: a ${scope} stays ${conds} for ${trigger.minutes} min`;
  return `Alert: ≥${trigger?.minCount ?? '?'} ${who} with ${conds}`;
}

/** tool_3 execute: activate a configuration (P6: from a suggestion, P7: manual). */
export function activateNotification(state, cfg, origin) {
  const n = validateNotification({ ...cfg, id: undefined, source: origin === 'manual' ? 'manual' : cfg.source || 'suggested' });
  n.activatedAt = state.clock.sessionMs;
  if (origin === 'manual') state.manual_notifications.push(n);
  else state.active_notifications.push(n);
  return n;
}

export function removeNotification(state, id) {
  state.active_notifications = state.active_notifications.filter((n) => n.id !== id);
  state.manual_notifications = state.manual_notifications.filter((n) => n.id !== id);
  delete state.tracker_counts[id];
  delete state.alert_matches[id];
}

export const allNotifications = (state) => [...state.active_notifications, ...state.manual_notifications];

function binLabel(def, v) {
  if (def.type !== 'numeric' || !def.bins) return String(v);
  const b = def.bins;
  for (let i = 0; i < b.length - 1; i++) {
    if (v >= b[i] && v < b[i + 1]) {
      if (b[i + 1] >= 1000) return `${b[i]}+`;
      if (Number.isInteger(b[i]) && b[i + 1] - b[i] === 1) return String(b[i]);
      return `${b[i]}–${Math.round(b[i + 1] * 100) / 100}`;
    }
  }
  return String(v);
}

function countRows(rows, n) {
  const matching = rows.filter((r) => matchesAll(r, n.conditions));
  if (!n.groupBy) return { matching: matching.length };
  const def = attrDef(n.scope, n.groupBy);
  const counts = {};
  if (def.type === 'numeric' && def.bins) for (let i = 0; i < def.bins.length - 1; i++) counts[binLabel(def, def.bins[i])] = 0;
  for (const r of matching) { const k = binLabel(def, r[n.groupBy]); counts[k] = (counts[k] || 0) + 1; }
  return counts;
}

const rowsOf = (snapshot, scope) => (scope === 'group' ? snapshot.groups : snapshot.students);

/** P8 tool_3 extract: counts of students/groups per tracked attribute, now and over time. */
export function extractTrackerCounts(state) {
  const out = {};
  const history = state.metrics_history.slice(-80);
  for (const n of allNotifications(state)) {
    if (n.kind !== 'tracker') continue;
    const current = countRows(rowsOf(state.live_metrics, n.scope), n);
    const series = [...history, state.live_metrics].map((s) => ({ time: s.time, counts: countRows(rowsOf(s, n.scope), n) }));
    out[n.id] = { current: Object.entries(current).map(([value, count]) => ({ value, count })), series };
  }
  return out;
}

/** P9 tool_3 evaluate: entities meeting each alert's criteria; whether the alert fires. */
export function evaluateAlerts(state) {
  const out = {};
  const snapshots = [...state.metrics_history, state.live_metrics];
  for (const n of allNotifications(state)) {
    if (n.kind !== 'alert') continue;
    const prev = state.alert_matches[n.id] || {};
    const rows = rowsOf(state.live_metrics, n.scope);
    let matches = [];
    if (n.trigger.type === 'count') {
      matches = rows.filter((r) => matchesAll(r, n.conditions)).map((r) => ({ entityId: r.id, name: r.name }));
    } else {
      for (const r of rows) {
        if (!matchesAll(r, n.conditions)) continue;
        let since = state.live_metrics.time;
        for (let i = snapshots.length - 2; i >= 0; i--) {
          const row = rowsOf(snapshots[i], n.scope).find((x) => x.id === r.id);
          if (!row || !matchesAll(row, n.conditions)) break;
          since = snapshots[i].time;
        }
        const minutes = (state.live_metrics.time - since) / MIN;
        if (minutes >= n.trigger.minutes) matches.push({ entityId: r.id, name: r.name, minutes: +minutes.toFixed(1) });
      }
    }
    const fired = n.trigger.type === 'count' ? matches.length >= n.trigger.minCount : matches.length > 0;
    const signature = matches.map((m) => m.entityId).sort().join(',');
    out[n.id] = {
      fired, matches, signature,
      firedAt: fired ? (prev.fired ? prev.firedAt : state.live_metrics.time) : null,
      acknowledged: fired && prev.ackSignature !== undefined && signature.split(',').every((id) => prev.ackSignature.split(',').includes(id)),
      ackSignature: fired ? prev.ackSignature : undefined,
    };
  }
  return out;
}
