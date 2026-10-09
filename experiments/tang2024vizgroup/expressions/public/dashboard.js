// Process 3 [tool_3 translate]: live_metrics + conversation_topics + group_discussion_summaries -> dashboard,
// view_mode -> dashboard_view, focus -> focused_dashboard. Pure rendering from state.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const GROUP_COLORS = { g1: 'var(--g1)', g2: 'var(--g2)', g3: 'var(--g3)', g4: 'var(--g4)' };
export const fmtT = (t) => `${Math.floor(t)}:${String(Math.round((t % 1) * 60)).padStart(2, '0')}`;

export function studentStatus(row, nExercises) {
  if (!row) return 'idle';
  if (row.solved >= nExercises) return 'done';
  if (row.sameErrorStreak >= 3 || row.frustration > 0) return 'stuck';
  if (row.minutesIdle >= 8) return 'idle';
  return 'working';
}

// Metric chips shown on tiles. Clicking one is the process-4 [human select] on the dashboard view.
const CHIP_METRICS = [
  ['failedSubmissions', (v) => `${v} failed`, (v) => v >= 3],
  ['sameErrorStreak', (v) => `same error ×${v}`, (v) => v >= 2, (v) => v > 0],
  ['minutesIdle', (v) => `idle ${Math.round(v)}m`, (v) => v >= 8, (v) => v >= 3],
  ['questions', (v) => `${v} questions`, (v) => v >= 3, (v) => v > 0],
  ['frustration', (v) => `frustrated ×${v}`, (v) => v > 0, (v) => v > 0],
  ['offTopic', (v) => `off-topic ×${v}`, (v) => v >= 2, (v) => v > 0],
  ['helpOffers', (v) => `helped ×${v}`, () => false, (v) => v > 0],
];
function chips(row, focusSel, all = false) {
  return CHIP_METRICS
    .filter(([k, , , show]) => all || !show || show(row[k]))
    .map(([k, label, hot]) => {
      const sel = focusSel && focusSel.entityId === row.studentId && focusSel.metric === k;
      return `<span class="chip ${hot(row[k]) ? 'hot' : ''} ${sel ? 'sel' : ''}" data-chip data-entity-type="student" data-entity-id="${row.studentId}" data-metric="${k}" data-value="${row[k]}">${esc(label(row[k]))}</span>`;
    }).join('');
}

function progress(state, studentId) {
  return `<div class="progress">${state.meta.exercises.map((ex) => {
    const rs = state.test_results.filter((r) => r.studentId === studentId && r.exerciseId === ex.id);
    const best = rs.reduce((m, r) => Math.max(m, r.passed / r.total), 0);
    const solved = best === 1;
    return `<span class="${solved ? 'solved' : ''}" title="${esc(ex.title)}: ${rs.length ? `${Math.round(best * 100)}% best` : 'not attempted'}"><i style="width:${best * 100}%"></i></span>`;
  }).join('')}</div>`;
}

function studentTile(state, row, ctx) {
  const status = studentStatus(row, state.meta.exercises.length);
  const ex = row.exercise ? state.meta.exercises.find((e) => e.id === row.exercise) : null;
  return `<div class="stile ${status}" data-entity="student:${row.studentId}">
    <div class="name"><span>${esc(row.student)}</span><span class="state-tag">${status}</span></div>
    ${progress(state, row.studentId)}
    <div class="small muted">${ex ? esc(ex.title) : 'no submissions'} · ${row.solved}/${state.meta.exercises.length} solved</div>
    <div class="chips">${chips(row, ctx.interactionFocus)}</div>
    ${row.lastError && status !== 'done' ? `<div class="lasterr" title="${esc(row.lastError)}">${esc(row.lastError)}</div>` : ''}
  </div>`;
}

export function groupTopics(state, groupId, n = 3) {
  const counts = {};
  for (const c of state.conversation_topics) if (c.groupId === groupId) counts[c.topic] = (counts[c.topic] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n);
}

function summaryHtml(state, groupId) {
  const s = state.group_discussion_summaries.find((x) => x.groupId === groupId);
  const running = state.status.p1_summaries?.status === 'running';
  const nMsgs = state.chat_messages.filter((m) => m.groupId === groupId).length;
  if (!s) return `<div class="summary loading">${nMsgs ? (running ? 'Summarising discussion…' : 'Waiting for summary…') : 'No messages yet.'}</div>`;
  const stale = s.basedOn !== nMsgs;
  return `<div class="summary" title="Summary at ${fmtT(s.t)} of ${s.basedOn} messages">${esc(s.summary)}${stale ? ` <span class="muted small">(${nMsgs - s.basedOn} new · ${running ? 'updating…' : 'queued'})</span>` : ''}</div>`;
}

/** dashboard_view in the chosen view_mode. */
export function renderDashboard(el, state, mode, ctx) {
  el.className = `dashboard ${mode}`;
  const rows = state.live_metrics.rows;
  if (mode === 'groups') {
    el.innerHTML = state.meta.groups.map((g) => `
      <div class="card" data-entity="group:${g.id}">
        <h3><span class="gdot" style="background:${GROUP_COLORS[g.id]}"></span>${esc(g.name)}
          <span class="muted small">${state.chat_messages.filter((m) => m.groupId === g.id).length} msgs · ${state.code_submissions.filter((s) => s.groupId === g.id).length} submissions</span></h3>
        ${summaryHtml(state, g.id)}
        <div class="topics">${groupTopics(state, g.id).map(([t, n]) => `<span class="topic">${esc(t)} · ${n}</span>`).join('') || '<span class="muted small">topics appear after clustering</span>'}</div>
        <div class="students-row">${g.students.map((sid) => studentTile(state, rows.find((r) => r.studentId === sid), ctx)).join('')}</div>
      </div>`).join('');
  } else if (mode === 'students') {
    const order = { stuck: 0, idle: 1, working: 2, done: 3 };
    const sorted = [...rows].sort((a, b) => order[studentStatus(a, 3)] - order[studentStatus(b, 3)] || b.failedSubmissions - a.failedSubmissions);
    el.innerHTML = sorted.map((r) => {
      const topics = [...new Set(state.conversation_topics.filter((c) => c.studentId === r.studentId).map((c) => c.topic))].slice(0, 2);
      return `<div class="card" style="padding:0;border:none;background:none" data-entity-wrap>
        ${studentTile(state, r, ctx).replace('<div class="name">', `<div class="small" style="color:${GROUP_COLORS[r.groupId]}">${esc(state.meta.groups.find((g) => g.id === r.groupId).name)}</div><div class="name">`)}
        <div class="topics" style="margin-top:4px">${topics.map((t) => `<span class="topic">${esc(t)}</span>`).join('')}</div></div>`;
    }).join('');
  } else {
    if (!state.cluster_summaries.length) {
      const running = state.status.p2_topics?.status === 'running';
      el.innerHTML = `<div class="card"><h3>Conversation topics</h3><div class="loading-line">${running ? 'Embedding and clustering messages…' : `Topics are computed automatically after every 12 new messages, or with “Recluster topics”.`}</div></div>`;
      return;
    }
    const max = Math.max(1, ...state.cluster_summaries.map((c) => c.size));
    el.innerHTML = state.cluster_summaries.map((c) => {
      const items = state.conversation_topics.filter((x) => x.topic === c.topic);
      const msgs = Object.fromEntries(state.chat_messages.map((m) => [m.id, m]));
      return `<div class="card topic-card" data-entity="topic:${c.cluster}">
        <h3>${esc(c.topic)} <span class="muted small">${c.size} msgs</span></h3>
        <div class="small">${esc(c.summary)}</div>
        <div class="bars">${state.meta.groups.map((g) => {
          const n = items.filter((x) => x.groupId === g.id).length;
          return `<div class="bar-row"><span>${esc(g.name)}</span><span class="b" style="width:${(n / max) * 100}%;background:${GROUP_COLORS[g.id]};min-width:${n ? 3 : 0}px"></span><span class="small">${n}</span></div>`;
        }).join('')}</div>
        <div class="small muted">${items.slice(-2).map((x) => `“${esc(msgs[x.messageId]?.text)}”`).join(' ')}</div>
      </div>`;
    }).join('');
  }
  // highlight focused items
  for (const item of ctx.focus?.items || []) el.querySelector(`[data-entity="${item}"]`)?.classList.add('focus');
}

// ---------- focused_dashboard ----------
const TOKENS = /(\/\/[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|\b(function|return|const|let|var|for|of|in|if|else|while|new|true|false|null|undefined|typeof)\b/g;
/** Tiny JS highlighter: tokenise raw code, escape each piece. */
export function highlight(code) {
  let out = '', last = 0;
  for (const m of code.matchAll(TOKENS)) {
    out += esc(code.slice(last, m.index));
    const cls = m[1] ? 'cm' : m[2] ? 'str' : m[3] ? 'num' : 'kw';
    out += `<span class="${cls}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

function studentDetail(state, sid, ctx) {
  const row = state.live_metrics.rows.find((r) => r.studentId === sid);
  const cats = Object.fromEntries(state.message_categories.map((c) => [c.messageId, c.category]));
  const topics = Object.fromEntries(state.conversation_topics.map((c) => [c.messageId, c.topic]));
  const subs = state.code_submissions.filter((s) => s.studentId === sid);
  const last = subs[subs.length - 1];
  const res = last && state.test_results.find((r) => r.submissionId === last.id);
  const msgs = state.chat_messages.filter((m) => m.studentId === sid).slice(-8);
  const metricKeys = Object.keys(state.meta.metrics);
  return `<div class="focus-item">
    <h4>${esc(row.student)} <span class="muted small">${esc(state.meta.groups.find((g) => g.id === row.groupId).name)} · ${studentStatus(row, 3)}</span></h4>
    <table class="metrics"><tbody>${metricKeys.map((k) => `<tr><th>${esc(state.meta.metrics[k].label)}</th><td class="num clickable" data-chip data-entity-type="student" data-entity-id="${sid}" data-metric="${k}" data-value="${row[k]}" title="Suggest notifications for this metric">${row[k]}</td></tr>`).join('')}</tbody></table>
    ${last ? `<div class="small" style="margin-top:6px">Latest submission · ${esc(last.exerciseId)} at ${fmtT(last.t)} · <b>${res ? `${res.passed}/${res.total} tests` : 'running…'}</b></div>
      <pre class="code">${highlight(last.code)}</pre>
      ${res?.failures.length ? `<div class="err">${res.failures.map((f) => `✗ ${esc(f.test)} — ${esc(f.error)}`).join('<br>')}</div>` : ''}` : '<div class="muted small">No submissions.</div>'}
    <div class="msgs" style="margin-top:6px">${msgs.map((m) => `<div class="msg"><span class="muted">${fmtT(m.t)}</span> ${esc(m.text)}<span class="cat cat-${cats[m.id]}">${cats[m.id] || '…'}${topics[m.id] ? ` · ${esc(topics[m.id])}` : ''}</span></div>`).join('') || '<span class="muted small">No messages.</span>'}</div>
  </div>`;
}

function groupDetail(state, gid, ctx) {
  const g = state.meta.groups.find((x) => x.id === gid);
  const cats = Object.fromEntries(state.message_categories.map((c) => [c.messageId, c.category]));
  const msgs = state.chat_messages.filter((m) => m.groupId === gid);
  const rows = state.live_metrics.rows.filter((r) => r.groupId === gid);
  const cols = ['solved', 'failedSubmissions', 'sameErrorStreak', 'minutesIdle', 'questions', 'helpOffers', 'frustration', 'offTopic'];
  return `<div class="focus-item">
    <h4><span class="gdot" style="background:${GROUP_COLORS[gid]}"></span> ${esc(g.name)}</h4>
    ${summaryHtml(state, gid)}
    <table class="metrics"><thead><tr><th></th>${cols.map((c) => `<th title="${esc(state.meta.metrics[c].label)}">${esc(state.meta.metrics[c].label.split(' ').slice(0, 2).join(' '))}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr><th>${esc(r.student)}</th>${cols.map((c) => `<td class="num clickable" data-chip data-entity-type="student" data-entity-id="${r.studentId}" data-metric="${c}" data-value="${r[c]}">${r[c]}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="msgs" style="margin-top:6px">${msgs.map((m) => `<div class="msg"><span class="muted">${fmtT(m.t)}</span> <span class="who">${esc(state.meta.students[m.studentId].name)}:</span> ${esc(m.text)}<span class="cat cat-${cats[m.id]}">${cats[m.id] || '…'}</span></div>`).join('')}</div>
  </div>`;
}

function topicDetail(state, cluster) {
  const c = state.cluster_summaries.find((x) => String(x.cluster) === String(cluster));
  if (!c) return '';
  const msgs = Object.fromEntries(state.chat_messages.map((m) => [m.id, m]));
  const items = state.conversation_topics.filter((x) => x.topic === c.topic);
  return `<div class="focus-item"><h4>${esc(c.topic)}</h4><div class="small">${esc(c.summary)}</div>
    <div class="msgs" style="margin-top:6px">${items.map((x) => { const m = msgs[x.messageId]; return m ? `<div class="msg"><span class="muted">${fmtT(m.t)}</span> <span class="who">${esc(state.meta.students[m.studentId].name)}:</span> ${esc(m.text)}</div>` : ''; }).join('')}</div></div>`;
}

/** focused_dashboard: detailed views of the items inside the focus region. */
export function renderFocused(el, state, focus, ctx) {
  if (!focus || !focus.items.length) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  const parts = focus.items.map((item) => {
    const [type, id] = item.split(':');
    if (type === 'student') return studentDetail(state, id, ctx);
    if (type === 'group') return groupDetail(state, id, ctx);
    if (type === 'topic') return topicDetail(state, id);
    return '';
  });
  el.innerHTML = `<h2><span>Focus · ${focus.items.length} item${focus.items.length > 1 ? 's' : ''}</span><button data-clear-focus>✕ clear focus</button></h2><div class="focus-grid">${parts.join('')}</div>`;
}
