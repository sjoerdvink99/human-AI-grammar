/* global d3 */
// tool_3 front end. Process 3 (dashboard views, focus), 4 (interaction -> suggestions),
// 6/7 (select/modify/specify notifications), 8/9 (tracker charts, flashing alerts).

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts = {}) => {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
};

let META = null;
let S = null; // latest server state
const ui = {
  view_mode: 'individual', // view_mode_1
  axes: { individual: ['progress', 'messages_recent'], group: ['avg_progress', 'messages_recent'] },
  focus: null, // focus_1: {scope:'student'|'group'|'conversation', ids:[], region?}
  expanded: new Set(),
  interaction_suggestions: [],
  interaction_focus: null,
  chartMode: {}, // tracker id -> 'bar'|'line' (instructor switch)
  entityCache: {},
};

const VIEW_SCOPE = { individual: 'student', group: 'group', structure: 'conversation' };
const attrs = (scope) => META.attributes[scope] || [];
const attrDef = (scope, key) => attrs(scope).find((a) => a.key === key);
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : v);
const nameOf = (id) => S.students.find((s) => s.id === id)?.name || S.groups.find((g) => g.id === id)?.name || id;
const groupColor = d3.scaleOrdinal(d3.schemeTableau10);
const topicColor = d3.scaleOrdinal(d3.schemeSet2.concat(d3.schemeDark2));
const catColor = d3.scaleOrdinal(['#e15759', '#4e79a7', '#f28e2b', '#59a14f', '#bab0ac', '#b07aa1']);

// ------------------------------------------------------------------------------------------------
// Process 3 — tool_3 translate: live_metrics + conversation_topics + summaries -> dashboard
function renderDashboard() {
  if (!S || !META) return;
  $('#clock').textContent = `session ${Math.floor(S.clock.minutes)}:${String(Math.floor((S.clock.minutes % 1) * 60)).padStart(2, '0')} · ${S.counts.submissions} submissions · ${S.counts.messages} messages`;
  $('#simToggle').textContent = S.clock.running ? 'Pause' : 'Resume';
  renderModelStatus();
  renderDashboardView();
  renderFocusedDashboard();
  renderSuggestions();
  renderRecommendation();
  renderActive();
  renderAlertNotifications();
}

// Process 3 — human specify view_mode -> tool_3 translate -> dashboard_view
function setViewMode(mode) {
  ui.view_mode = mode;
  ui.focus = null;
  document.querySelectorAll('#viewTabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
  renderAxisSelectors();
  renderDashboard();
}

function renderAxisSelectors() {
  const scope = VIEW_SCOPE[ui.view_mode];
  $('#axes').hidden = scope === 'conversation';
  if (scope === 'conversation') return;
  const numeric = attrs(scope).filter((a) => a.type === 'numeric');
  for (const [i, sel] of [[0, $('#xAttr')], [1, $('#yAttr')]]) {
    sel.innerHTML = numeric.map((a) => `<option value="${a.key}">${esc(a.label)}</option>`).join('');
    sel.value = ui.axes[ui.view_mode][i];
  }
}

const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
const jitter = (id, k) => (((hash(id + k) % 1000) + 1000) % 1000) / 1000 - 0.5;

function scatterData() {
  const mode = ui.view_mode;
  if (mode === 'structure') {
    return S.conversations.filter((c) => S.projection[c.id]).map((c) => ({
      id: c.id, x: S.projection[c.id][0], y: S.projection[c.id][1], label: `${nameOf(c.groupId)} #${c.id.split('-c')[1]}`,
      color: topicColor(S.conversation_topics[c.id] || 'unassigned'), r: 4 + Math.min(6, c.messageIds.length / 2), row: c,
    }));
  }
  const [xa, ya] = ui.axes[mode];
  const rows = mode === 'group' ? S.live_metrics.groups : S.live_metrics.students;
  const sx = attrDef(VIEW_SCOPE[mode], xa); const sy = attrDef(VIEW_SCOPE[mode], ya);
  const jx = (sx.max - sx.min) * 0.025; const jy = (sy.max - sy.min) * 0.025;
  return rows.map((r) => ({
    id: r.id, row: r, label: r.name,
    vx: r[xa], vy: r[ya],
    x: r[xa] + jitter(r.id, 'x') * jx, y: r[ya] + jitter(r.id, 'y') * jy,
    color: mode === 'group' ? topicColor(r.topic) : groupColor(r.group),
    r: mode === 'group' ? 7 + 3 * r.participating_members : 6,
  }));
}

function renderDashboardView() {
  const svg = d3.select('#scatter');
  const box = svg.node().getBoundingClientRect();
  const W = Math.max(300, box.width); const H = Math.max(240, box.height);
  const m = { l: 44, r: 16, t: 12, b: 36 };
  svg.attr('viewBox', `0 0 ${W} ${H}`);
  const data = scatterData();
  const mode = ui.view_mode;
  let x; let y;
  if (mode === 'structure') {
    const ex = d3.extent(data, (d) => d.x); const ey = d3.extent(data, (d) => d.y);
    const pad = (e) => (e[0] === undefined ? [-1, 1] : [e[0] - 0.1 - (e[1] - e[0]) * 0.08, e[1] + 0.1 + (e[1] - e[0]) * 0.08]);
    x = d3.scaleLinear().domain(pad(ex)).range([m.l, W - m.r]);
    y = d3.scaleLinear().domain(pad(ey)).range([H - m.b, m.t]);
  } else {
    const sx = attrDef(VIEW_SCOPE[mode], ui.axes[mode][0]); const sy = attrDef(VIEW_SCOPE[mode], ui.axes[mode][1]);
    const maxX = Math.max(sx.max, d3.max(data, (d) => d.vx) || 0); const maxY = Math.max(sy.max, d3.max(data, (d) => d.vy) || 0);
    x = d3.scaleLinear().domain([sx.min - (maxX - sx.min) * 0.05, maxX * 1.05]).range([m.l, W - m.r]);
    y = d3.scaleLinear().domain([sy.min - (maxY - sy.min) * 0.05, maxY * 1.05]).range([H - m.b, m.t]);
  }
  ui.scales = { x, y };

  let g = svg.select('g.axes');
  if (g.empty()) {
    g = svg.append('g').attr('class', 'axes');
    svg.append('g').attr('class', 'brush');
    svg.append('g').attr('class', 'points');
  }
  g.selectAll('*').remove();
  if (mode !== 'structure') {
    g.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6));
    g.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5));
    g.append('text').attr('class', 'axisLabel').attr('x', W - m.r).attr('y', H - 4).attr('text-anchor', 'end').text(attrDef(VIEW_SCOPE[mode], ui.axes[mode][0]).label);
    g.append('text').attr('class', 'axisLabel').attr('x', 4).attr('y', m.t + 2).attr('text-anchor', 'start').attr('transform', `rotate(90 4 ${m.t})`).text(attrDef(VIEW_SCOPE[mode], ui.axes[mode][1]).label);
  } else {
    g.append('text').attr('class', 'axisLabel').attr('x', W - m.r).attr('y', H - 6).attr('text-anchor', 'end').text('conversation embeddings, 2-D projection (similar conversations are close)');
  }

  // human select: brush a region
  const brush = d3.brush().extent([[m.l, m.t], [W - m.r, H - m.b]]).on('end', (ev) => {
    if (!ev.selection) return;
    const [[x0, y0], [x1, y1]] = ev.selection;
    const ids = data.filter((d) => x(d.x) >= x0 && x(d.x) <= x1 && y(d.y) >= y0 && y(d.y) <= y1).map((d) => d.id);
    svg.select('g.brush').call(brush.move, null);
    if (!ids.length) return;
    const region = mode === 'structure' ? null : { x: [x.invert(x0), x.invert(x1)], y: [y.invert(y1), y.invert(y0)] };
    setFocus({ scope: VIEW_SCOPE[mode], ids, region });
  });
  svg.select('g.brush').call(brush);

  const sel = new Set(ui.focus?.scope === VIEW_SCOPE[mode] ? ui.focus.ids : []);
  const flagged = alertedIds();
  const pts = svg.select('g.points').selectAll('g.pt').data(data, (d) => d.id);
  const enter = pts.enter().append('g').attr('class', 'pt').attr('transform', (d) => `translate(${x(d.x)},${y(d.y)})`);
  enter.append('circle');
  enter.append('text').attr('dx', 9).attr('dy', 4);
  enter.append('title');
  pts.exit().remove();
  const all = enter.merge(pts);
  all.on('click', (ev, d) => { ev.stopPropagation(); setFocus({ scope: VIEW_SCOPE[mode], ids: [d.id] }); });
  all.transition().duration(600).attr('transform', (d) => `translate(${x(d.x)},${y(d.y)})`);
  all.classed('selected', (d) => sel.has(d.id)).classed('dim', (d) => sel.size > 0 && !sel.has(d.id)).classed('alerted', (d) => flagged.has(d.id));
  all.select('circle').attr('r', (d) => d.r).attr('fill', (d) => d.color);
  all.select('text').text((d) => (mode === 'structure' && !sel.has(d.id) ? '' : d.label));
  all.select('title').text((d) => (mode === 'structure' ? `${d.label}\ntopic: ${S.conversation_topics[d.id] || 'unassigned'}` : `${d.label}\n${ui.axes[mode][0]}: ${fmt(d.vx)}\n${ui.axes[mode][1]}: ${fmt(d.vy)}`));
  $('#scatterHint').textContent = mode === 'structure'
    ? (S.topics_run?.status === 'running' ? 'Topic modeling is running…' : (data.length ? 'Each point is a conversation segment, coloured by matched topic.' : 'No topic model yet.'))
    : 'Click a point or drag to highlight a region.';
  renderLegend(data);
  renderInfoTable();
}

function renderLegend() {
  const mode = ui.view_mode;
  let items;
  if (mode === 'individual') items = S.groups.map((g) => [g.name, groupColor(g.id)]);
  else if (mode === 'group') items = [...new Set(S.live_metrics.groups.map((g) => g.topic))].map((t) => [t, topicColor(t)]);
  else items = [...new Set(Object.values(S.conversation_topics))].map((t) => [t, topicColor(t)]);
  const extra = mode === 'group' ? '<span class="muted">size = participating members</span>' : '';
  $('#legend').innerHTML = items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('') + extra +
    (alertedIds().size ? '<span><i class="ring"></i>in a fired alert</span>' : '');
}

function alertedIds() {
  const s = new Set();
  for (const a of Object.values(S.alert_matches || {})) if (a.fired) a.matches.forEach((m) => s.add(m.entityId));
  return s;
}

// Process 3 — human select (focus) -> tool_3 translate -> focused_dashboard; Process 4 — human select -> interaction_focus
function setFocus(focus) {
  ui.focus = focus;
  renderDashboard();
  if (focus) sendInteraction(focusToInteraction(focus));
}

function focusToInteraction(focus) {
  const mode = ui.view_mode;
  if (focus.scope === 'conversation') {
    const topics = [...new Set(focus.ids.map((id) => S.conversation_topics[id]).filter(Boolean))];
    const groups = [...new Set(focus.ids.map((id) => S.conversations.find((c) => c.id === id)?.groupId))];
    return topics.length === 1 ? { source: 'topic', scope: 'group', entityIds: groups, attributes: { topic: topics[0] } } : null;
  }
  const [xa, ya] = ui.axes[mode];
  if (focus.region) {
    return { source: 'region', scope: focus.scope, entityIds: focus.ids, attributes: { [xa]: { min: focus.region.x[0], max: focus.region.x[1] }, [ya]: { min: focus.region.y[0], max: focus.region.y[1] } } };
  }
  const rows = focus.scope === 'group' ? S.live_metrics.groups : S.live_metrics.students;
  const r = rows.find((x) => x.id === focus.ids[0]);
  if (!r) return null;
  const attributes = { [xa]: r[xa], [ya]: r[ya] };
  return { source: 'point', scope: focus.scope, entityIds: focus.ids, attributes };
}

async function sendInteraction(focusRecord) {
  if (!focusRecord) return;
  try {
    const out = await api('/api/interaction', { method: 'POST', body: focusRecord });
    ui.interaction_focus = out.interaction_focus;
    ui.interaction_suggestions = out.interaction_suggestions;
    renderSuggestions();
  } catch (e) { console.warn(e); }
}

// Information table for each view (expanding an issue or topic is a Process 4 interaction)
function renderInfoTable() {
  const el = $('#infoTable');
  const scroll = el.scrollTop;
  const mode = ui.view_mode;
  let html = '';
  if (mode === 'individual') {
    const by = d3.group(S.live_metrics.students, (s) => s.code_issue);
    const rows = [...by.entries()].sort((a, b) => b[1].length - a[1].length);
    html += `<h3>Code issues <span class="muted">first failing test of each student's latest submission</span></h3><table><thead><tr><th></th><th>Issue</th><th>Students</th><th>Avg attempts</th></tr></thead><tbody>`;
    for (const [issue, studs] of rows) {
      const key = `issue:${issue}`;
      const open = ui.expanded.has(key);
      html += `<tr class="expander ${open ? 'open' : ''}" data-key="${esc(key)}" data-kind="issue" data-value="${esc(issue)}"><td>${open ? '▾' : '▸'}</td><td>${esc(issue)}</td><td><span class="bar" style="width:${studs.length * 8}px"></span> ${studs.length}</td><td>${d3.mean(studs, (s) => s.attempts_on_exercise).toFixed(1)}</td></tr>`;
      if (open) html += `<tr class="sub"><td></td><td colspan="3">${studs.map((s) => `<a href="#" data-pick="${s.id}" data-scope="student">${esc(s.name)}</a> <span class="muted">(${esc(nameOf(s.group))}, ${s.attempts_on_exercise} attempts, idle ${s.idle_minutes}m)</span>`).join('<br>')}</td></tr>`;
    }
    html += '</tbody></table>';
    const recent = S.chat_messages.filter((m) => m.time >= S.live_metrics.time - 5 * 60000);
    const counts = d3.rollup(recent, (v) => v.length, (m) => S.message_categories[m.id] || 'uncategorised');
    html += `<h3>Message categories <span class="muted">last 5 min</span></h3><div class="catbars">${[...META.categories, 'uncategorised'].map((c) => `<div><span>${c}</span><span><span class="bar" style="width:${(counts.get(c) || 0) * 6}px;background:${c === 'uncategorised' ? '#ccc' : catColor(c)}"></span> ${counts.get(c) || 0}</span></div>`).join('')}</div>`;
  } else if (mode === 'group') {
    const by = d3.group(S.live_metrics.groups, (g) => g.topic);
    html += `<h3>Conversation topics <span class="muted">latest topic per group</span></h3><table><thead><tr><th></th><th>Topic</th><th>Groups</th></tr></thead><tbody>`;
    for (const [topic, gs] of by) {
      const key = `topic:${topic}`; const open = ui.expanded.has(key);
      html += `<tr class="expander ${open ? 'open' : ''}" data-key="${esc(key)}" data-kind="topic" data-value="${esc(topic)}"><td>${open ? '▾' : '▸'}</td><td><i class="dot" style="background:${topicColor(topic)}"></i>${esc(topic)}</td><td>${gs.map((g) => esc(g.name)).join(', ')}</td></tr>`;
      if (open) html += `<tr class="sub"><td></td><td colspan="2">${gs.map((g) => `<b><a href="#" data-pick="${g.id}" data-scope="group">${esc(g.name)}</a></b>: ${esc(g.summary || '(no summary yet)')}`).join('<br>')}</td></tr>`;
    }
    html += `</tbody></table><h3>Groups</h3><table><thead><tr><th>Group</th><th>Avg progress</th><th>Msgs 5m</th><th>Active</th><th>Mostly</th><th>Discussion summary</th></tr></thead><tbody>`;
    for (const g of S.live_metrics.groups) {
      html += `<tr><td><a href="#" data-pick="${g.id}" data-scope="group">${esc(g.name)}</a></td><td><span class="bar" style="width:${g.avg_progress * 60}px"></span> ${Math.round(g.avg_progress * 100)}%</td><td>${g.messages_recent}</td><td>${g.participating_members}/${g.members}</td><td>${esc(g.dominant_category)}</td><td class="summary">${esc(g.summary || '…')}</td></tr>`;
    }
    html += '</tbody></table>';
  } else {
    html += `<h3>Topic clusters <span class="muted">${S.topics_run?.status === 'running' ? 'updating…' : S.topics_run?.status === 'error' ? `error: ${esc(S.topics_run.error)}` : ''}</span> <button class="link" id="rerunTopics">re-run topic modeling</button></h3>`;
    html += `<table><thead><tr><th></th><th>Matched topic</th><th>Cluster summary</th><th>Conv.</th></tr></thead><tbody>`;
    for (const c of S.cluster_summaries) {
      const key = `cluster:${c.cluster}`; const open = ui.expanded.has(key);
      html += `<tr class="expander ${open ? 'open' : ''}" data-key="${esc(key)}" data-kind="topic" data-value="${esc(c.topic)}"><td>${open ? '▾' : '▸'}</td><td><i class="dot" style="background:${topicColor(c.topic)}"></i>${esc(c.topic)}<div class="muted small">“${esc(c.title)}” · match ${c.matchScore}</div></td><td>${esc(c.summary)}</td><td>${c.conversationIds.length}</td></tr>`;
      if (open) html += `<tr class="sub"><td></td><td colspan="3">${c.conversationIds.map((id) => `<a href="#" data-pick="${id}" data-scope="conversation">${esc(id)}</a>`).join(', ')}</td></tr>`;
    }
    html += '</tbody></table>';
  }
  el.innerHTML = html;
  el.scrollTop = scroll;
}

$('#infoTable').addEventListener('click', (ev) => {
  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    ev.preventDefault();
    setFocus({ scope: pick.dataset.scope, ids: [pick.dataset.pick] });
    return;
  }
  if (ev.target.id === 'rerunTopics') { api('/api/topics/run', { method: 'POST' }); return; }
  const row = ev.target.closest('tr.expander');
  if (!row) return;
  const key = row.dataset.key;
  if (ui.expanded.has(key)) { ui.expanded.delete(key); renderInfoTable(); return; }
  ui.expanded.add(key);
  renderInfoTable();
  // Process 4: expanding an issue or topic is an interaction from which alerts are suggested
  const value = row.dataset.value;
  if (row.dataset.kind === 'issue') {
    const ids = S.live_metrics.students.filter((s) => s.code_issue === value).map((s) => s.id);
    sendInteraction({ source: 'issue', scope: 'student', entityIds: ids, attributes: { code_issue: value } });
  } else {
    const ids = S.live_metrics.groups.filter((g) => g.topic === value).map((g) => g.id);
    sendInteraction({ source: 'topic', scope: 'group', entityIds: ids, attributes: { topic: value } });
  }
});

// ------------------------------------------------------------------------------------------------
// Process 3 — tool_3 translate -> focused_dashboard
async function loadEntity(scope, id) {
  const key = `${scope}:${id}`;
  const c = ui.entityCache[key];
  if (c && Date.now() - c.at < 4000) return c.data;
  const data = await api(`/api/entity/${scope}/${id}`);
  ui.entityCache[key] = { at: Date.now(), data };
  return data;
}

function sparkline(values, { w = 150, h = 30, max = null } = {}) {
  if (values.length < 2) return '';
  const x = d3.scaleLinear().domain([0, values.length - 1]).range([2, w - 2]);
  const y = d3.scaleLinear().domain([0, max ?? (d3.max(values) || 1)]).range([h - 2, 2]);
  return `<svg class="spark" width="${w}" height="${h}"><path d="${d3.line().x((_, i) => x(i)).y((v) => y(v))(values)}"/></svg>`;
}

const messageHtml = (m) => `<div class="msg"><span class="who">${esc(nameOf(m.studentId))}</span> <span class="cat" style="background:${S.message_categories[m.id] ? catColor(S.message_categories[m.id]) : '#ccc'}">${esc(S.message_categories[m.id] || '…')}</span> ${esc(m.text)}</div>`;

async function renderFocusedDashboard() {
  const el = $('#detail');
  $('#clearFocus').hidden = !ui.focus;
  const f = ui.focus;
  if (!f) { el.innerHTML = '<p class="muted">Select students, groups or conversations in the scatterplot to inspect their performance, discussions and history.</p>'; return; }
  if (f.ids.length > 1) {
    const scope = f.scope;
    if (scope === 'conversation') { el.innerHTML = `<p>${f.ids.length} conversations selected.</p>` + f.ids.map((id) => convDetail(id)).join('<hr>'); return; }
    const rows = (scope === 'group' ? S.live_metrics.groups : S.live_metrics.students).filter((r) => f.ids.includes(r.id));
    const cols = scope === 'group' ? ['avg_progress', 'messages_recent', 'participating_members', 'topic'] : ['progress', 'code_issue', 'attempts_on_exercise', 'messages_recent', 'idle_minutes'];
    el.innerHTML = `<p><b>${rows.length} ${scope}s selected</b>${f.region ? ' in the highlighted region' : ''}.</p><table><thead><tr><th>Name</th>${cols.map((c) => `<th>${esc(attrDef(scope, c).label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><td><a href="#" data-pick="${r.id}" data-scope="${scope}">${esc(r.name)}</a></td>${cols.map((c) => `<td>${esc(fmt(r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    return;
  }
  const id = f.ids[0];
  if (f.scope === 'conversation') { el.innerHTML = convDetail(id); return; }
  const row = (f.scope === 'group' ? S.live_metrics.groups : S.live_metrics.students).find((r) => r.id === id);
  if (!row) { el.innerHTML = '<p class="muted">Not found.</p>'; return; }
  let data;
  try { data = await loadEntity(f.scope, id); } catch { data = { history: [], tests: [] }; }
  if (ui.focus !== f) return;
  const metrics = attrs(f.scope).map((a) => `<div><span>${esc(a.label)}</span><b>${esc(fmt(row[a.key]))}</b></div>`).join('');
  let html = '';
  if (f.scope === 'student') {
    const latestByEx = {};
    for (const t of data.tests) latestByEx[t.exerciseId] = t;
    html += `<h3>${esc(row.name)} <span class="muted">${esc(nameOf(row.group))}</span></h3>`;
    html += `<div class="sparks"><div>progress ${sparkline(data.history.map((h) => h.progress), { max: 1 })}</div><div>messages (5m) ${sparkline(data.history.map((h) => h.messages_recent))}</div></div>`;
    html += `<div class="metrics">${metrics}</div><h4>Unit tests (latest per exercise)</h4>`;
    html += META.exercises.map((ex) => { const t = latestByEx[ex.id]; return `<div class="tests"><span class="exname">${esc(ex.fnName)}</span>${t ? t.results.map((r) => `<span class="chip ${r.pass ? 'pass' : 'fail'}" title="${esc(r.error || 'pass')}">${esc(r.test)}</span>`).join('') : '<span class="muted">no submission</span>'}</div>`; }).join('');
    if (data.latestCode) html += `<h4>Latest code <span class="muted">${esc(data.latestCode.exerciseId)}</span></h4><pre class="code">${esc(data.latestCode.code)}</pre>`;
    html += `<h4>Recent messages</h4>${S.chat_messages.filter((m) => m.studentId === id).slice(-8).map(messageHtml).join('') || '<p class="muted">none</p>'}`;
  } else {
    const g = S.groups.find((x) => x.id === id);
    const members = S.live_metrics.students.filter((s) => s.group === id);
    html += `<h3>${esc(row.name)} <span class="muted">topic: ${esc(row.topic)}</span></h3>`;
    html += `<div class="summaryBox">${esc(S.group_discussion_summaries[id]?.text || 'No summary yet.')} <button class="link" data-regen="${id}">regenerate</button></div>`;
    html += `<div class="sparks"><div>avg progress ${sparkline(data.history.map((h) => h.avg_progress), { max: 1 })}</div><div>messages (5m) ${sparkline(data.history.map((h) => h.messages_recent))}</div></div>`;
    html += `<div class="metrics">${metrics}</div><h4>Members</h4><table>${members.map((s) => `<tr><td><a href="#" data-pick="${s.id}" data-scope="student">${esc(s.name)}</a></td><td><span class="bar" style="width:${s.progress * 60}px"></span> ${Math.round(s.progress * 100)}%</td><td>${esc(s.code_issue)}</td><td>${s.messages_recent} msgs</td></tr>`).join('')}</table>`;
    html += `<h4>Group chat</h4>${S.chat_messages.filter((m) => m.groupId === g.id).slice(-12).map(messageHtml).join('') || '<p class="muted">none</p>'}`;
  }
  const scroll = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = scroll;
}

function convDetail(id) {
  const c = S.conversations.find((x) => x.id === id);
  if (!c) return '<p class="muted">Conversation not found.</p>';
  const cl = S.cluster_summaries.find((x) => x.conversationIds.includes(id));
  const msgs = c.messageIds.map((mid) => S.chat_messages.find((m) => m.id === mid)).filter(Boolean);
  return `<h3>${esc(nameOf(c.groupId))} · conversation ${esc(id)}</h3><p>Topic: <b>${esc(S.conversation_topics[id] || 'unassigned')}</b>${cl ? `<br><span class="muted">${esc(cl.summary)}</span>` : ''}</p>${msgs.map(messageHtml).join('')}`;
}

$('#detail').addEventListener('click', async (ev) => {
  const pick = ev.target.closest('[data-pick]');
  if (pick) { ev.preventDefault(); const scope = pick.dataset.scope; if (VIEW_SCOPE[ui.view_mode] !== scope) setViewMode(scope === 'group' ? 'group' : 'individual'); setFocus({ scope, ids: [pick.dataset.pick] }); return; }
  const regen = ev.target.dataset.regen;
  if (regen) { ev.target.textContent = 'regenerating…'; try { await api(`/api/groups/${regen}/summary`, { method: 'POST' }); } catch (e) { alert(e.message); } }
});
$('#clearFocus').onclick = () => { ui.focus = null; renderDashboard(); };

// ------------------------------------------------------------------------------------------------
// Suggestions (P4 interaction_suggestions + P5 historic_suggestions) — Process 6 human select
function suggestionCard(s) {
  return `<div class="card ${s.kind}"><div class="cardHead"><span class="kind">${s.kind}</span> <span class="src">${s.source === 'history' ? 'from history' : 'from your interaction'}</span></div>
    <div class="cardName">${esc(s.name)}</div><button data-customize="${s.id}">Customize &amp; activate</button></div>`;
}
function renderSuggestions() {
  const el = $('#suggestions');
  const inter = ui.interaction_suggestions;
  const hist = S?.historic_suggestions || [];
  let html = '';
  if (inter.length) html += `<div class="muted small">${esc(inter[0].rationale)}</div>${inter.map(suggestionCard).join('')}`;
  if (hist.length) html += `<div class="muted small">From historical activity:</div>${hist.map(suggestionCard).join('')}`;
  el.innerHTML = html || '<p class="muted small">Click a point, highlight a region, or expand an issue or topic to get suggestions — or ask for recommendations from history.</p>';
}
$('#suggestions').addEventListener('click', (ev) => {
  const id = ev.target.dataset.customize;
  if (!id) return;
  const s = [...ui.interaction_suggestions, ...(S.historic_suggestions || [])].find((x) => x.id === id); // selected_suggestion_1
  if (s) openEditor(s, 'suggestion');
});

// Process 5 status and intermediate representations
function renderRecommendation() {
  const r = S.recommendation;
  const el = $('#recommendation');
  $('#recommendBtn').disabled = r?.status === 'running';
  $('#recommendBtn').textContent = r?.status === 'running' ? `Analysing… (${r.stage})` : 'Recommend from history';
  if (!r) { el.innerHTML = ''; return; }
  if (r.status === 'error') { el.innerHTML = `<p class="error">Recommendation failed: ${esc(r.error)} <button class="link" id="retryReco">retry</button></p>`; return; }
  if (r.status === 'running') { el.innerHTML = `<p class="muted small"><span class="spinner"></span> ${r.student_histories || 0} ${r.scope} histories → ${esc(r.stage)}</p>`; return; }
  const open = ui.expanded.has('reco');
  el.innerHTML = `<div class="reco"><div><b>Common issue</b> <span class="muted small">(${r.scope}s)</span>: ${esc(r.common_issue_summary)}</div>
    <div class="small">Attributes: ${(r.issue_attributes || []).map((a) => `<code>${esc(a)}</code>`).join(' ')}</div>
    <button class="link" id="toggleReco">${open ? 'hide' : 'show'} top ${r.top_issues?.length || 0} cases (of ${r.ranked_issues?.length || 0} ranked)</button>
    ${open ? `<ol class="top">${(r.top_issues || []).map((t) => `<li><a href="#" data-pickreco="${t.entityId}" data-scope="${r.scope}">${esc(t.name)}</a> <span class="sev">${t.seriousness}/10</span> ${esc(t.rationale)}<ul>${t.issues.map((i) => `<li><span class="muted">${i.type}:</span> ${esc(i.description)}</li>`).join('')}</ul></li>`).join('')}</ol>` : ''}</div>`;
}
$('#recommendation').addEventListener('click', (ev) => {
  if (ev.target.id === 'toggleReco') { ui.expanded.has('reco') ? ui.expanded.delete('reco') : ui.expanded.add('reco'); renderRecommendation(); }
  if (ev.target.id === 'retryReco') startRecommendation();
  const p = ev.target.closest('[data-pickreco]');
  if (p) { ev.preventDefault(); setViewMode(p.dataset.scope === 'group' ? 'group' : 'individual'); setFocus({ scope: p.dataset.scope, ids: [p.dataset.pickreco] }); }
});
const startRecommendation = () => api('/api/recommend', { method: 'POST', body: { scope: $('#recommendScope').value } }).catch((e) => alert(e.message));
$('#recommendBtn').onclick = startRecommendation;

// ------------------------------------------------------------------------------------------------
// Process 6 (human modify) and 7 (human specify): editor -> notification_configuration -> tool_3 execute
let editing = null;
function openEditor(cfg, origin) {
  editing = { origin, cfg: JSON.parse(JSON.stringify(cfg)) };
  const f = $('#editorForm');
  $('#editorTitle').textContent = origin === 'manual' ? 'New tracker or alert' : 'Customize suggested notification';
  $('#editorRationale').textContent = cfg.rationale || '';
  f.kind.value = cfg.kind || 'alert';
  f.scope.value = cfg.scope || 'student';
  f.name.value = origin === 'manual' ? '' : cfg.name || '';
  f.chart.value = cfg.chart || 'bar';
  f.triggerType.value = cfg.trigger?.type || 'count';
  f.minCount.value = cfg.trigger?.minCount ?? 2;
  f.minutes.value = cfg.trigger?.minutes ?? 5;
  fillGroupBy(cfg.groupBy);
  renderConditions(cfg.conditions || []);
  syncEditor();
  $('#editor').showModal();
}
function fillGroupBy(value) {
  const f = $('#editorForm');
  f.groupBy.innerHTML = `<option value="">(only count matches)</option>` + attrs(f.scope.value).map((a) => `<option value="${a.key}">${esc(a.label)}</option>`).join('');
  f.groupBy.value = value || '';
}
function renderConditions(conds) {
  const scope = $('#editorForm').scope.value;
  $('#conditions').innerHTML = conds.map((c, i) => `<div class="cond" data-i="${i}">
    <select class="cAttr">${attrs(scope).map((a) => `<option value="${a.key}" ${a.key === c.attribute ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</select>
    <select class="cOp">${META.ops.map((o) => `<option ${o === c.op ? 'selected' : ''}>${o}</option>`).join('')}</select>
    <input class="cVal" value="${esc(c.value)}" list="valueOptions" />
    <button type="button" class="link cDel">✕</button></div>`).join('') || '<p class="muted small">No conditions.</p>';
}
function readConfig() {
  const f = $('#editorForm');
  const conditions = [...document.querySelectorAll('#conditions .cond')].map((d) => ({ attribute: d.querySelector('.cAttr').value, op: d.querySelector('.cOp').value, value: d.querySelector('.cVal').value }));
  const kind = f.kind.value;
  const cfg = { kind, scope: f.scope.value, name: f.name.value, conditions, source: editing?.cfg.source || 'manual', rationale: editing?.cfg.rationale || '' };
  if (kind === 'tracker') { cfg.groupBy = f.groupBy.value || null; cfg.chart = f.chart.value; }
  else cfg.trigger = f.triggerType.value === 'duration' ? { type: 'duration', minutes: Number(f.minutes.value) } : { type: 'count', minCount: Number(f.minCount.value) };
  return cfg;
}
function testCond(row, c, def) {
  const v = row[c.attribute];
  if (def?.type === 'numeric' && !['==', '!='].includes(c.op)) { const n = Number(c.value); return { '<': v < n, '<=': v <= n, '>': v > n, '>=': v >= n }[c.op]; }
  return c.op === '==' ? String(v) === String(c.value) : String(v) !== String(c.value);
}
async function syncEditor() {
  const f = $('#editorForm');
  f.querySelectorAll('.trackerOnly').forEach((e) => (e.hidden = f.kind.value !== 'tracker'));
  f.querySelectorAll('.alertOnly').forEach((e) => (e.hidden = f.kind.value !== 'alert'));
  const cfg = readConfig();
  const rows = cfg.scope === 'group' ? S.live_metrics.groups : S.live_metrics.students;
  const n = rows.filter((r) => cfg.conditions.every((c) => testCond(r, c, attrDef(cfg.scope, c.attribute)))).length;
  $('#editorPreview').textContent = `${n} of ${rows.length} ${cfg.scope}s match these conditions right now.`;
  try { const v = await api('/api/notifications/validate', { method: 'POST', body: cfg }); $('#editorError').textContent = ''; if (!f.name.value) f.name.placeholder = v.name; $('#activateBtn').disabled = false; }
  catch (e) { $('#editorError').textContent = e.message; $('#activateBtn').disabled = true; }
}
$('#editorForm').addEventListener('input', (ev) => {
  if (ev.target.classList.contains('cAttr')) {
    const scope = $('#editorForm').scope.value; const vals = [...new Set((scope === 'group' ? S.live_metrics.groups : S.live_metrics.students).map((r) => r[ev.target.value]))];
    const def = attrDef(scope, ev.target.value);
    const row = ev.target.closest('.cond');
    row.querySelector('.cOp').value = def.type === 'categorical' ? '==' : '>=';
    row.querySelector('.cVal').value = def.type === 'categorical' ? vals[0] ?? '' : def.min;
  }
  if (ev.target.name === 'scope') { fillGroupBy(null); renderConditions([]); }
  syncEditor();
});
$('#editorForm').addEventListener('focusin', (ev) => {
  if (!ev.target.classList.contains('cVal')) return;
  const scope = $('#editorForm').scope.value; const attr = ev.target.closest('.cond').querySelector('.cAttr').value;
  const vals = [...new Set((scope === 'group' ? S.live_metrics.groups : S.live_metrics.students).map((r) => r[attr]))];
  $('#valueOptions').innerHTML = vals.map((v) => `<option value="${esc(v)}">`).join('');
});
$('#editorForm').addEventListener('click', (ev) => {
  if (ev.target.classList.contains('cDel')) { const cfg = readConfig(); cfg.conditions.splice(Number(ev.target.closest('.cond').dataset.i), 1); renderConditions(cfg.conditions); syncEditor(); }
});
$('#addCondition').onclick = () => {
  const cfg = readConfig(); const a = attrs(cfg.scope)[0];
  cfg.conditions.push({ attribute: a.key, op: '<=', value: a.max }); renderConditions(cfg.conditions); syncEditor();
};
$('#editor').addEventListener('close', async () => {
  if ($('#editor').returnValue !== 'activate' || !editing) return;
  try {
    await api('/api/notifications', { method: 'POST', body: { config: readConfig(), origin: editing.origin } });
  } catch (e) { alert(`Could not activate: ${e.message}`); }
  editing = null;
});
$('#newNotification').onclick = () => openEditor({ kind: 'alert', scope: VIEW_SCOPE[ui.view_mode] === 'group' ? 'group' : 'student', conditions: [], source: 'manual' }, 'manual');

// ------------------------------------------------------------------------------------------------
// Active notifications: Process 8 tool_3 translate -> tracker_charts; Process 9 alert list
function renderActive() {
  const el = $('#active');
  const list = [...S.active_notifications, ...S.manual_notifications];
  if (!list.length) { el.innerHTML = '<p class="muted small">No trackers or alerts yet.</p>'; return; }
  el.innerHTML = list.map((n) => {
    const head = `<div class="cardHead"><span class="kind">${n.kind}</span> <span class="src">${n.source}</span><button class="link del" data-del="${n.id}" title="Remove">✕</button></div><div class="cardName">${esc(n.name)}</div>`;
    if (n.kind === 'tracker') {
      const mode = ui.chartMode[n.id] || n.chart;
      return `<div class="card tracker">${head}<div class="chartSwitch"><button data-chart="${n.id}" data-mode="bar" class="${mode === 'bar' ? 'on' : ''}">bars</button><button data-chart="${n.id}" data-mode="line" class="${mode === 'line' ? 'on' : ''}">over time</button></div><svg class="trackerChart" data-id="${n.id}"></svg></div>`;
    }
    const m = S.alert_matches[n.id];
    return `<div class="card alert ${m?.fired ? 'fired' : ''}">${head}<div class="small">${m?.fired ? `triggered · ${m.matches.length} match` : `quiet · ${m?.matches.length ?? 0} currently match`}</div></div>`;
  }).join('');
  el.querySelectorAll('svg.trackerChart').forEach((svg) => renderTrackerCharts(svg, list.find((n) => n.id === svg.dataset.id)));
}
$('#active').addEventListener('click', (ev) => {
  const del = ev.target.dataset.del;
  if (del) { api(`/api/notifications/${del}`, { method: 'DELETE' }); return; }
  if (ev.target.dataset.chart) { ui.chartMode[ev.target.dataset.chart] = ev.target.dataset.mode; renderActive(); }
});

function renderTrackerCharts(svgEl, n) {
  const tc = S.tracker_counts[n.id];
  if (!tc) return;
  const W = 300; const H = 120; const m = { l: 28, r: 8, t: 6, b: 30 };
  const svg = d3.select(svgEl).attr('viewBox', `0 0 ${W} ${H}`);
  const mode = ui.chartMode[n.id] || n.chart;
  if (mode === 'bar') {
    const x = d3.scaleBand().domain(tc.current.map((d) => d.value)).range([m.l, W - m.r]).padding(0.2);
    const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(tc.current, (d) => d.count))]).nice().range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickFormat((t) => (t.length > 14 ? `${t.slice(0, 13)}…` : t))).selectAll('text').attr('transform', 'rotate(-18)').style('text-anchor', 'end');
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat(d3.format('d')));
    svg.selectAll('rect.b').data(tc.current).join('rect').attr('class', 'b').attr('x', (d) => x(d.value)).attr('width', x.bandwidth()).attr('y', (d) => y(d.count)).attr('height', (d) => y(0) - y(d.count)).append('title').text((d) => `${d.value}: ${d.count}`);
  } else {
    const keys = [...new Set(tc.series.flatMap((s) => Object.keys(s.counts)))];
    const x = d3.scaleLinear().domain(d3.extent(tc.series, (s) => s.time / 60000)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, Math.max(1, d3.max(tc.series, (s) => d3.max(Object.values(s.counts))))]).nice().range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(5).tickFormat((d) => `${d}m`));
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(3).tickFormat(d3.format('d')));
    const color = d3.scaleOrdinal(d3.schemeTableau10).domain(keys);
    for (const k of keys) {
      svg.append('path').attr('fill', 'none').attr('stroke', color(k)).attr('stroke-width', 1.6).attr('d', d3.line().x((s) => x(s.time / 60000)).y((s) => y(s.counts[k] || 0))(tc.series)).append('title').text(k);
    }
    if (keys.length > 1) {
      const t = svg.append('text').attr('x', W - m.r).attr('y', 10).attr('text-anchor', 'end').attr('class', 'tiny');
      keys.slice(0, 6).forEach((k, i) => t.append('tspan').attr('fill', color(k)).text(`${i ? ' · ' : ''}${k.length > 16 ? `${k.slice(0, 15)}…` : k}`));
    }
  }
}

// Process 9 — tool_3 translate: alert_matches -> flashing alert_notifications
function renderAlertNotifications() {
  const all = [...S.active_notifications, ...S.manual_notifications].filter((n) => n.kind === 'alert');
  const fired = all.filter((n) => S.alert_matches[n.id]?.fired);
  $('#alerts').innerHTML = fired.length ? fired.map((n) => {
    const m = S.alert_matches[n.id];
    return `<div class="alertCard ${m.acknowledged ? '' : 'flash'}"><div class="cardName">⚠ ${esc(n.name)}</div>
      <div class="small">${m.matches.map((x) => `${esc(x.name)}${x.minutes ? ` (${x.minutes}m)` : ''}`).join(', ')}</div>
      <button data-inspect="${n.id}">Inspect</button> ${m.acknowledged ? '<span class="muted small">acknowledged</span>' : `<button class="link" data-ack="${n.id}">acknowledge</button>`}</div>`;
  }).join('') : '<p class="muted small">No alerts triggered.</p>';
  document.title = fired.some((n) => !S.alert_matches[n.id].acknowledged) ? '⚠ System X · alert' : 'System X · Class monitor';
}
$('#alerts').addEventListener('click', (ev) => {
  const ins = ev.target.dataset.inspect;
  if (ins) {
    const n = [...S.active_notifications, ...S.manual_notifications].find((x) => x.id === ins);
    const ids = S.alert_matches[ins].matches.map((m) => m.entityId);
    if (VIEW_SCOPE[ui.view_mode] !== n.scope) setViewMode(n.scope === 'group' ? 'group' : 'individual');
    ui.focus = { scope: n.scope, ids };
    renderDashboard();
  }
  const ack = ev.target.dataset.ack;
  if (ack) api(`/api/notifications/${ack}/ack`, { method: 'POST' });
});

// ------------------------------------------------------------------------------------------------
function renderModelStatus() {
  const jobs = S.model_jobs || [];
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  $('#modelStatus').innerHTML = running.length ? `<span class="spinner"></span> ${running.length} model call${running.length > 1 ? 's' : ''} running` : `<span class="okdot"></span> models idle`;
  $('#jobs').innerHTML = jobs.slice(-8).reverse().map((j) => `<span class="job ${j.status}" title="${esc(j.error || '')}">${j.status === 'running' ? '<span class="spinner"></span>' : j.status === 'error' ? '✕' : j.status === 'done' ? '✓' : '…'} ${esc(j.step)}${j.ended ? ` · ${((j.ended - j.started) / 1000).toFixed(1)}s` : ''}</span>`).join('');
}

// ------------------------------------------------------------------------------------------------
document.querySelectorAll('#viewTabs button').forEach((b) => (b.onclick = () => setViewMode(b.dataset.view)));
$('#xAttr').onchange = (e) => { ui.axes[ui.view_mode][0] = e.target.value; ui.focus = null; renderDashboard(); };
$('#yAttr').onchange = (e) => { ui.axes[ui.view_mode][1] = e.target.value; ui.focus = null; renderDashboard(); };
$('#simToggle').onclick = () => api('/api/sim', { method: 'POST', body: { running: !S.clock.running } });
$('#simSpeed').onchange = (e) => api('/api/sim', { method: 'POST', body: { speed: Number(e.target.value) } });
window.addEventListener('resize', () => renderDashboardView());

async function init() {
  META = await api('/api/meta');
  renderAxisSelectors();
  const es = new EventSource('/api/events');
  es.addEventListener('state', (ev) => {
    S = JSON.parse(ev.data);
    renderDashboard();
  });
}
init();
