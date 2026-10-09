// Instructor app: wires state from the server to the views and the human steps of processes 3, 4, 6, 7.
import { renderDashboard, renderFocused, esc, fmtT } from './dashboard.js';
import { renderTrackers } from './trackers.js';

let state = null;
const ui = {
  view_mode: 'groups',       // P3 view_mode (instruction categorical)
  focus: null,               // P3 focus (selection spatial): {x,y,w,h,items}
  interaction_focus: null,   // P4 interaction_focus (selection record)
  selected_suggestion: null, // P6 selected_suggestion
  tab: 'suggestions',
  seenAlerts: null,
  dragging: false,
};
const $ = (s, el = document) => el.querySelector(s);
const api = (path, body) => fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; });

// ---------------- live state ----------------
const es = new EventSource('/api/stream');
es.addEventListener('state', (e) => { state = JSON.parse(e.data); render(); });

function render() {
  if (!state) return;
  renderHeader();
  if (!ui.dragging) {
    renderDashboard($('#dashboard'), state, ui.view_mode, ui);
    renderFocused($('#focused'), state, ui.focus, ui);
  }
  renderSuggestionsTab();
  renderNotificationsTab();
  renderTrackers($('#tab-trackers'), state, describe);
  renderAlertsTab();
  updatePreviews();
}

// ---------------- header / clock ----------------
const STEP_LABELS = { p1_assign: 'categorise messages', p1_summaries: 'group summaries', p2_topics: 'topics', p5_history: 'history analysis' };
function renderHeader() {
  const c = state.clock;
  $('#clock-t').textContent = `${fmtT(c.t)} / ${fmtT(c.end)}`;
  $('#btn-play').textContent = c.playing ? '❚❚' : '▶';
  $('#speed').value = String(c.speed);
  $('#model-status').innerHTML = Object.entries(STEP_LABELS).map(([k, label]) => {
    const s = state.status[k];
    return `<span class="pill ${s?.status || ''}" title="${esc(s?.error || s?.status || 'not run yet')}">${label}${s?.status === 'error' ? ' ⚠' : ''}</span>`;
  }).join('') + `<span class="pill" title="model provider">${esc(state.llm.provider)} · ${state.llm.calls} calls</span>`;
}
$('#btn-play').onclick = () => api('/api/clock', { action: state?.clock.playing ? 'pause' : 'play' });
$('#btn-step').onclick = () => api('/api/clock', { action: 'step', t: 1 });
$('#btn-end').onclick = () => api('/api/clock', { action: 'end' });
$('#btn-reset').onclick = () => { if (confirm('Reset the class replay and all derived state?')) { ui.focus = null; ui.interaction_focus = null; ui.selected_suggestion = null; ui.seenAlerts = null; api('/api/clock', { action: 'reset' }); } };
$('#speed').onchange = (e) => api('/api/clock', { speed: Number(e.target.value) });
$('#btn-topics').onclick = () => api('/api/topics/recluster', {});

// ---------------- P3: human specify view_mode ----------------
$('#view-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  ui.view_mode = b.dataset.mode;
  ui.focus = null;
  for (const x of $('#view-mode').children) x.classList.toggle('on', x === b);
  render();
});

// ---------------- P3: human select focus (click or drag a region) / P4: human select metric chip ----------------
const dash = $('#dashboard');
const main = $('.main');
let start = null, brush = null;
dash.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('[data-chip]')) return;
  const r = main.getBoundingClientRect();
  start = { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX, cy: e.clientY };
});
window.addEventListener('mousemove', (e) => {
  if (!start) return;
  if (!ui.dragging && Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 6) return;
  ui.dragging = true;
  if (!brush) { brush = document.createElement('div'); brush.className = 'brush'; main.appendChild(brush); }
  const r = main.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  Object.assign(brush.style, { left: `${Math.min(x, start.x)}px`, top: `${Math.min(y, start.y)}px`, width: `${Math.abs(x - start.x)}px`, height: `${Math.abs(y - start.y)}px` });
});
window.addEventListener('mouseup', (e) => {
  if (!start) return;
  let items;
  if (ui.dragging && brush) {
    const b = brush.getBoundingClientRect();
    items = entitiesInRect(b);
    ui.focus = { x: b.left, y: b.top, w: b.width, h: b.height, items };
    brush.remove(); brush = null;
  } else {
    const el = e.target.closest?.('[data-entity]');
    if (el && dash.contains(el)) {
      const b = el.getBoundingClientRect();
      const id = el.dataset.entity;
      const already = ui.focus?.items.length === 1 && ui.focus.items[0] === id;
      ui.focus = already ? null : { x: b.left, y: b.top, w: b.width, h: b.height, items: [id] };
    }
  }
  start = null; ui.dragging = false;
  render();
});
function entitiesInRect(b) {
  const all = [...dash.querySelectorAll('[data-entity]')].map((el) => ({ el, r: el.getBoundingClientRect() }));
  const intersects = (r) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
  const contained = (r) => r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom;
  let pick = all.filter((x) => contained(x.r));
  if (pick.length) pick = pick.filter((x) => !pick.some((o) => o !== x && o.el.contains(x.el))); // outermost fully-covered
  else {
    pick = all.filter((x) => intersects(x.r));
    pick = pick.filter((x) => !pick.some((o) => o !== x && x.el.contains(o.el))); // innermost touched
  }
  return pick.map((x) => x.el.dataset.entity);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-clear-focus]')) { ui.focus = null; render(); return; }
  const chip = e.target.closest('[data-chip]');
  if (chip) selectInteraction(chip.dataset);
});

/** P4: interaction_focus -> [tool_3 compose] -> interaction_suggestions */
async function selectInteraction(d) {
  ui.interaction_focus = { entityType: d.entityType, entityId: d.entityId, metric: d.metric, value: Number(d.value) };
  ui.selected_suggestion = null;
  setTab('suggestions');
  try { await api('/api/suggestions/interaction', ui.interaction_focus); } catch (err) { alert(err.message); }
}

// ---------------- sidebar tabs ----------------
function setTab(t) {
  ui.tab = t;
  for (const b of $('#tabs').children) b.classList.toggle('on', b.dataset.tab === t);
  for (const id of ['suggestions', 'notifications', 'trackers', 'alerts']) $(`#tab-${id}`).classList.toggle('hidden', id !== t);
  if (t === 'alerts' && state) { ui.unseen = 0; renderAlertsTab(); }
}
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });

// ---------------- P4 + P5 suggestions, P6 select/modify/execute ----------------
const sugTab = $('#tab-suggestions');
sugTab.innerHTML = '<div id="sugg-body"></div><div id="sugg-editor"></div>';
function scopeName(scope) {
  if (scope === 'all') return 'any student';
  if (state.meta.students[scope]) return state.meta.students[scope].name;
  return state.meta.groups.find((g) => g.id === scope)?.name || scope;
}
function describe(c) { return `${scopeName(c.scope)}: ${state.meta.metrics[c.metric]?.label || c.metric} ${c.op} ${c.threshold}`; }

function suggItem(s) {
  return `<div class="sugg ${ui.selected_suggestion?.id === s.id ? 'sel' : ''}" data-sugg="${s.id}">
    <div class="t">${esc(s.title)}<span class="kind">${s.config.kind}</span></div><div class="r">${esc(s.rationale)}</div></div>`;
}

function renderSuggestionsTab() {
  const st = state.status.p5_history;
  const running = st?.status === 'running';
  const f = state.interaction_focus;
  const top = new Set(state.top_issues.map((r) => r.issue));
  $('#sugg-body').innerHTML = `
    <h3>From your selection</h3>
    ${f ? `<div class="small muted" style="margin-bottom:6px">Selected: <b>${esc(scopeName(f.entityId))}</b> · ${esc(state.meta.metrics[f.metric].label)} = ${f.value}</div>${state.interaction_suggestions.map(suggItem).join('')}`
      : '<div class="muted small">Click a metric chip or a value in a focused table to get notification suggestions for it.</div>'}
    <h3>From student histories</h3>
    <button id="btn-analyze" ${running ? 'disabled' : ''}>${running ? 'Analysing histories…' : state.common_issue_summary ? 'Re-analyse student histories' : 'Analyse student histories'}</button>
    ${st?.status === 'error' ? `<div class="err">Analysis failed: ${esc(st.error)}</div>` : ''}
    ${running ? `<div class="loading-line">${!state.identified_issues.length ? 'Evaluating each student history…' : !state.ranked_issues.length ? 'Ranking issues…' : 'Summarising common issues…'}</div>` : ''}
    ${state.common_issue_summary ? `<div class="box" style="margin-top:8px">${esc(state.common_issue_summary.text)}<div class="small muted">at ${fmtT(state.common_issue_summary.t)}</div></div>` : ''}
    ${state.ranked_issues.length ? `<details ${state.historic_suggestions.length ? '' : 'open'}><summary class="small">Ranked issues (${state.ranked_issues.length}) · top ${state.top_issues.length} used</summary>
      ${state.ranked_issues.map((r) => `<div class="issue ${top.has(r.issue) ? 'top' : ''}">${esc(r.issue)} <span class="muted small">${r.students.map((s) => esc(state.meta.students[s]?.name || s)).join(', ')}</span>
        <div class="bar"><i style="width:${r.score * 100}%"></i></div></div>`).join('')}
      ${state.identified_issues.length ? `<details><summary class="small muted">Per-student issues (${state.identified_issues.length})</summary>${state.identified_issues.map((i) => `<div class="small"><b>${esc(state.meta.students[i.studentId].name)}</b> · ${esc(i.issue)} (sev ${i.severity}) — <span class="muted">${esc(i.evidence)}</span></div>`).join('')}</details>` : ''}
    </details>` : ''}
    ${state.issue_attributes.length ? `<div class="small muted" style="margin:6px 0">Detected by: ${state.issue_attributes.map((a) => `${esc(a.issue)} → <b>${esc(state.meta.metrics[a.attribute].label)}</b>`).join('; ')}</div>` : ''}
    ${state.historic_suggestions.map(suggItem).join('')}`;
}
sugTab.addEventListener('click', (e) => {
  if (e.target.id === 'btn-analyze') { api('/api/history/analyze', {}); return; }
  const el = e.target.closest('[data-sugg]');
  if (!el) return;
  const s = [...state.interaction_suggestions, ...state.historic_suggestions].find((x) => x.id === el.dataset.sugg);
  if (!s) return;
  ui.selected_suggestion = s; // P6 [human select]
  renderSuggestionsTab();
  // P6 [human modify]: editable notification_configuration
  configForm($('#sugg-editor'), { ...s.config }, {
    title: 'Edit and activate',
    submitLabel: 'Activate notification',
    onCancel: () => { ui.selected_suggestion = null; $('#sugg-editor').innerHTML = ''; renderSuggestionsTab(); },
    onSubmit: async (config) => { // P6 [tool_3 execute]
      await api('/api/notifications/active', { config, suggestionId: s.id });
      ui.selected_suggestion = null; $('#sugg-editor').innerHTML = '';
      setTab('notifications');
    },
  });
  $('#sugg-editor').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

// ---------------- configuration form (shared by P6 modify and P7 specify) ----------------
function configForm(container, cfg, { title, submitLabel, onSubmit, onCancel }) {
  const m = state.meta;
  container.innerHTML = `<h3>${esc(title)}</h3><form class="cfg">
    <label>Name</label><input name="name" value="${esc(cfg.name || '')}" required>
    <label>Type</label><select name="kind">${['alert', 'tracker', 'both'].map((k) => `<option ${cfg.kind === k ? 'selected' : ''} value="${k}">${k === 'both' ? 'alert + tracker' : k}</option>`).join('')}</select>
    <label>Who</label><select name="scope"><option value="all">any student</option>
      ${m.groups.map((g) => `<optgroup label="${esc(g.name)}"><option value="${g.id}" ${cfg.scope === g.id ? 'selected' : ''}>anyone in ${esc(g.name)}</option>${g.students.map((s) => `<option value="${s}" ${cfg.scope === s ? 'selected' : ''}>${esc(m.students[s].name)}</option>`).join('')}</optgroup>`).join('')}</select>
    <label>Metric</label><select name="metric">${Object.entries(m.metrics).map(([k, v]) => `<option value="${k}" ${cfg.metric === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
    <label>Condition</label><div style="display:flex;gap:6px"><select name="op" style="width:70px">${['>=', '<=', '>', '<', '=='].map((o) => `<option ${cfg.op === o ? 'selected' : ''}>${o}</option>`).join('')}</select><input name="threshold" type="number" step="any" value="${esc(cfg.threshold ?? '')}" required></div>
    <div class="preview" data-preview></div>
    <div class="err row-full" data-error></div>
    <div class="actions"><button type="button" data-cancel>Cancel</button><button class="primary" type="submit">${esc(submitLabel)}</button></div>
  </form>`;
  if (cfg.scope && !container.querySelector(`select[name=scope] option[value="${cfg.scope}"]`)) container.querySelector('select[name=scope]').value = 'all';
  const form = container.querySelector('form');
  const read = () => { const d = Object.fromEntries(new FormData(form)); d.threshold = Number(d.threshold); return d; };
  form.addEventListener('input', () => updatePreviews());
  form.querySelector('[data-cancel]').onclick = onCancel;
  form.onsubmit = async (e) => {
    e.preventDefault();
    try { await onSubmit(read()); } catch (err) { form.querySelector('[data-error]').textContent = err.message; }
  };
  form._read = read;
  updatePreviews();
}
function matching(cfg) {
  const test = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b, '==': (a, b) => a === b }[cfg.op];
  return state.live_metrics.rows.filter((r) => (cfg.scope === 'all' || cfg.scope === r.studentId || cfg.scope === r.groupId) && test(Number(r[cfg.metric]), cfg.threshold));
}
function updatePreviews() {
  for (const form of document.querySelectorAll('form.cfg')) {
    if (!form._read) continue;
    const m = matching(form._read());
    form.querySelector('[data-preview]').textContent = `Would match ${m.length} student${m.length === 1 ? '' : 's'} right now${m.length ? `: ${m.map((r) => r.student).join(', ')}` : ''}.`;
  }
}

// ---------------- P7: human specify manual notification from the dashboard ----------------
$('#btn-new-notification').onclick = () => {
  const item = ui.focus?.items[0];
  const scope = item && /^(student|group):/.test(item) ? item.split(':')[1] : 'all';
  const modal = $('#modal');
  modal.classList.remove('hidden');
  modal.innerHTML = '<div class="dialog"></div>';
  const close = () => { modal.classList.add('hidden'); modal.innerHTML = ''; };
  configForm(modal.firstChild, { name: '', kind: 'alert', scope, metric: 'failedSubmissions', op: '>=', threshold: 3 }, {
    title: 'New notification',
    submitLabel: 'Create',
    onCancel: close,
    onSubmit: async (config) => { await api('/api/notifications/manual', { config }); close(); setTab('notifications'); }, // P7 [tool_3 execute]
  });
};

// ---------------- notifications list ----------------
function renderNotificationsTab() {
  const list = (arr) => arr.map((n) => `<div class="note"><div><b>${esc(n.name)}</b><span class="kind">${n.kind}</span><div class="small muted">${esc(describe(n))} · since ${fmtT(n.createdAt)}</div></div><button data-del="${n.id}" title="Remove">✕</button></div>`).join('');
  $('#badge-notes').textContent = String(state.active_notifications.length + state.manual_notifications.length || '');
  $('#tab-notifications').innerHTML = `
    <h3>Active (from suggestions)</h3>${list(state.active_notifications) || '<div class="muted small">None. Select a suggestion, edit it, and activate it.</div>'}
    <h3>Manual</h3>${list(state.manual_notifications) || '<div class="muted small">None. Use “+ New notification” above the dashboard.</div>'}`;
}
$('#tab-notifications').addEventListener('click', (e) => {
  const b = e.target.closest('[data-del]');
  if (b) api('/api/notifications/delete', { id: b.dataset.del });
});

// ---------------- P9: alert_notifications (toasts + log) ----------------
function renderAlertsTab() {
  const all = state.alert_matches;
  if (ui.seenAlerts === null) ui.seenAlerts = all.length; // no toasts for alerts that existed before page load
  const fresh = all.slice(ui.seenAlerts);
  ui.seenAlerts = all.length;
  for (const a of fresh.slice(-4)) toast(a);
  ui.unseen = ui.tab === 'alerts' ? 0 : (ui.unseen || 0) + fresh.length;
  $('#badge-alerts').textContent = ui.unseen ? String(ui.unseen) : '';
  $('#tab-alerts').innerHTML = all.length ? [...all].reverse().map((a) => `<div class="alert-row" data-student="${a.studentId}">
      <b>${esc(state.meta.students[a.studentId].name)}</b> · ${esc(a.notificationName)} <span class="muted">(${esc(state.meta.metrics[a.metric].label)} = ${a.value}) at ${fmtT(a.t)}</span>
      ${a.context ? `<div class="small muted">${esc(a.context)}</div>` : ''}</div>`).join('')
    : '<div class="muted">Alerts appear here when a student starts matching an alert notification.</div>';
}
function toast(a) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<b>${esc(state.meta.students[a.studentId].name)}</b> · ${esc(a.notificationName)}<div class="small muted">${esc(state.meta.metrics[a.metric].label)} = ${a.value} at ${fmtT(a.t)}${a.context ? ` — ${esc(a.context)}` : ''}</div>`;
  el.onclick = () => { focusStudent(a.studentId); el.remove(); };
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 9000);
}
$('#tab-alerts').addEventListener('click', (e) => { const r = e.target.closest('[data-student]'); if (r) focusStudent(r.dataset.student); });
function focusStudent(sid) {
  ui.focus = { items: [`student:${sid}`] };
  render();
  $('#focused').scrollIntoView({ behavior: 'smooth' });
}
