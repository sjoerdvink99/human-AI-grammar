// Process 4 — Suggest Notifications from Instructor Interactions
// dashboard_view + live_metrics -> [human select] -> interaction_focus -> [tool_3 compose] -> interaction_suggestions
import { attrDef } from './attributes.js';
import { autoName } from './notifications.js';
import { uid } from './state.js';

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

function niceThreshold(def, v, up) {
  const step = def.max <= 1 ? 0.05 : 1;
  const r = up ? Math.ceil(v / step - 1e-9) * step : Math.floor(v / step + 1e-9) * step;
  return +r.toFixed(2);
}

/**
 * Validates an interaction_focus record coming from the dashboard.
 * {source:'point'|'region'|'issue'|'topic', scope:'student'|'group', entityIds:[], attributes:{key: value | {min,max}}}
 */
export function normalizeFocus(f) {
  if (!f || !['point', 'region', 'issue', 'topic', 'category'].includes(f.source)) throw Object.assign(new Error('invalid interaction focus source'), { status: 400 });
  if (!['student', 'group'].includes(f.scope)) throw Object.assign(new Error('invalid scope'), { status: 400 });
  const attributes = {};
  for (const [k, v] of Object.entries(f.attributes || {})) if (attrDef(f.scope, k)) attributes[k] = v;
  return { source: f.source, scope: f.scope, entityIds: (f.entityIds || []).map(String), attributes };
}

/** tool_3 compose: derive notification criteria from the selected attributes and values. */
export function composeInteractionSuggestions(focus, liveMetrics) {
  const rows = focus.scope === 'group' ? liveMetrics.groups : liveMetrics.students;
  const who = focus.scope === 'group' ? 'groups' : 'students';
  const conditions = [];
  const categorical = [];
  for (const [key, val] of Object.entries(focus.attributes)) {
    const def = attrDef(focus.scope, key);
    if (val && typeof val === 'object' && 'min' in val) { // region bounds
      if (def.type !== 'numeric') continue;
      // clamp the brushed range to the attribute's range; drop bounds that would not restrict anything
      const lo = niceThreshold(def, Math.max(def.min, Number(val.min)), false);
      const hi = niceThreshold(def, Number(val.max), true);
      const observedMax = Math.max(def.max, ...rows.map((r) => Number(r[key]) || 0));
      if (lo > def.min) conditions.push({ attribute: key, op: '>=', value: lo });
      if (hi < observedMax) conditions.push({ attribute: key, op: '<=', value: hi });
    } else if (def.type === 'numeric') {
      const v = Number(val);
      const med = median(rows.map((r) => Number(r[key]) || 0));
      // a value at or below the class median becomes an upper bound, above becomes a lower bound
      if (v <= med) conditions.push({ attribute: key, op: '<=', value: niceThreshold(def, v, true) });
      else conditions.push({ attribute: key, op: '>=', value: niceThreshold(def, v, false) });
    } else if (val !== undefined && val !== null && val !== '' && val !== 'none' && val !== 'unassigned') {
      conditions.push({ attribute: key, op: '==', value: String(val) });
      categorical.push(key);
    }
  }
  if (!conditions.length) return [];
  const matchingNow = focus.entityIds.length;
  const base = { scope: focus.scope, source: 'interaction', rationale: describeFocus(focus) };
  const suggestions = [];
  const minCount = focus.source === 'region' ? Math.max(2, matchingNow) : Math.max(2, Math.ceil(rows.length * 0.15));
  suggestions.push({ ...base, kind: 'alert', conditions, trigger: { type: 'count', minCount } });
  if (focus.source !== 'region' || focus.entityIds.length <= 3) {
    suggestions.push({ ...base, kind: 'alert', conditions, trigger: { type: 'duration', minutes: 5 } });
  }
  if (categorical.length) {
    const others = conditions.filter((c) => c.attribute !== categorical[0]);
    suggestions.push({ ...base, kind: 'tracker', groupBy: categorical[0], conditions: others, chart: 'bar' });
  } else {
    suggestions.push({ ...base, kind: 'tracker', groupBy: null, conditions, chart: 'line' });
    const first = Object.keys(focus.attributes)[0];
    if (first) suggestions.push({ ...base, kind: 'tracker', groupBy: first, conditions: [], chart: 'bar' });
  }
  return suggestions.map((s) => ({ ...s, id: uid('s'), name: autoName(s), who }));
}

function describeFocus(f) {
  const parts = Object.entries(f.attributes).map(([k, v]) => (v && typeof v === 'object' ? `${k} in [${(+v.min).toFixed(2)}, ${(+v.max).toFixed(2)}]` : `${k} = ${v}`));
  const what = { point: 'clicked point', region: 'highlighted region', issue: 'expanded code issue', topic: 'expanded topic', category: 'expanded category' }[f.source];
  return `From your ${what} (${f.entityIds.length} ${f.scope}${f.entityIds.length === 1 ? '' : 's'}): ${parts.join(', ')}`;
}
