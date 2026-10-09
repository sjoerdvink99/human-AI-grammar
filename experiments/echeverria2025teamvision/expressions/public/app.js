// Teacher console. Processes:
//  P1 assignTag · P2 specifyNote · P3–P7 runProcess · P8 selectInterval · P9/P10 projectVisualisations · P11 projectVideo
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const parseTime = (v) => { const m = String(v).trim().match(/^(\d+):(\d{1,2})$/); return m ? +m[1] * 60 + +m[2] : Number.isFinite(+v) ? +v : null; };
const COLORS = ['#2a6fdb', '#e07a1f', '#2e9e6a', '#b23a8f', '#7a5cd6', '#c2a000', '#1a9fb0', '#8a5a2b'];
const VIZ = [
  ['priority_chart', 'Priority behaviours'],
  ['ward_map', 'Ward map'],
  ['sociogram', 'Sociogram'],
  ['communication_network', 'Communication network'],
];

const state = {
  sessionId: localStorage.getItem('sessionId'),
  session: null,
  config: null,
  selectedTagId: null,
  mode: 'v1',
  picked: { v1: new Set(), v2: new Set() }, // overview_visualisations_1 / filtered_visualisations_1
  clockBase: null,
  pollTimer: null,
  pendingPolls: 0, // keep polling briefly after starting a process
};

async function api(url, opts = {}) {
  const r = await fetch(url, { headers: opts.body && !(opts.body instanceof Blob) && typeof opts.body === 'string' ? { 'Content-Type': 'application/json' } : {}, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const post = (url, body, method = 'POST') => api(url, { method, body: JSON.stringify(body || {}) });
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = `toast ${bad ? 'bad' : ''}`; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const S = () => `/api/sessions/${state.sessionId}`;

// ---------------- sessions ----------------
async function loadSessions() {
  const list = await api('/api/sessions');
  if (!list.length) { const s = await post('/api/sessions', { name: 'New simulation' }); list.push(s); }
  if (!list.some((s) => s.id === state.sessionId)) state.sessionId = list[0].id;
  $('#sessionSelect').innerHTML = list.map((s) => `<option value="${s.id}" ${s.id === state.sessionId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  await refresh();
}
$('#sessionSelect').onchange = guard(async (e) => { state.sessionId = e.target.value; localStorage.setItem('sessionId', state.sessionId); state.selectedTagId = null; state.picked = { v1: new Set(), v2: new Set() }; await refresh(); });
$('#newSession').onclick = guard(async () => {
  const name = prompt('Name of the simulation session', `Simulation ${new Date().toLocaleString()}`);
  if (!name) return;
  const s = await post('/api/sessions', { name });
  state.sessionId = s.id; localStorage.setItem('sessionId', s.id);
  await loadSessions();
});

async function refresh() {
  const s = await api(S());
  state.session = s;
  state.clockBase = { at: performance.now(), t: s.clockNow, running: !!s.clock.startedAt };
  renderAll();
  const running = Object.values(s.status || {}).some((x) => x.state === 'running');
  clearTimeout(state.pollTimer);
  if (state.pendingPolls > 0) state.pendingPolls--;
  if (running || state.pendingPolls > 0) state.pollTimer = setTimeout(guard(refresh), 1500);
}

function renderAll() {
  renderObserve();
  renderData();
  renderDebrief();
}

// ---------------- tabs ----------------
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tabpanel').forEach((p) => p.classList.toggle('active', p.id === `tab-${b.dataset.tab}`));
  if (b.dataset.tab === 'debrief') renderDebrief();
}));

// ================= OBSERVE =================
function clockNow() {
  const c = state.clockBase;
  if (!c) return 0;
  return c.t + (c.running ? (performance.now() - c.at) / 1000 : 0);
}
setInterval(() => { $('#clock').textContent = fmt(clockNow()); }, 250);
const clockAct = (action, t) => guard(async () => { const r = await post(`${S()}/clock`, { action, t }); state.clockBase = { at: performance.now(), t: r.clockNow, running: !!r.clock.startedAt }; });
$('#clockStart').onclick = clockAct('start');
$('#clockPause').onclick = clockAct('pause');
$('#clockReset').onclick = clockAct('reset');
$('#clockSetBtn').onclick = () => { const t = parseTime($('#clockSet').value); if (t === null) return toast('Use m:ss', true); clockAct('set', t)(); };

function renderObserve() {
  const s = state.session;
  // tag_options_1*
  $('#tagOptions').innerHTML = s.tagOptions.map((o) => `<button class="tagbtn" data-tag="${esc(o)}">${esc(o)}</button>`).join('');
  document.querySelectorAll('.tagbtn').forEach((b) => (b.onclick = guard(() => assignTag(b.dataset.tag))));
  // event_tags_1*
  const notesBy = {};
  for (const n of s.observationNotes) (notesBy[n.tagId || ''] ||= []).push(n);
  $('#eventTags').innerHTML = s.eventTags.length ? s.eventTags.map((t) => `
    <li class="${t.id === state.selectedTagId ? 'sel' : ''}" data-id="${t.id}">
      <span class="time">${fmt(t.t)}</span><span class="tagname">${esc(t.tag)}</span>
      ${notesBy[t.id] ? `<span class="badge">${notesBy[t.id].length} note${notesBy[t.id].length > 1 ? 's' : ''}</span>` : ''}
      <button class="x" data-del="${t.id}" title="Delete tag">×</button>
    </li>`).join('') : '<li class="empty">No tags yet — press a tag button while the simulation runs.</li>';
  document.querySelectorAll('#eventTags li[data-id]').forEach((li) => (li.onclick = (e) => {
    if (e.target.dataset.del) return;
    state.selectedTagId = state.selectedTagId === li.dataset.id ? null : li.dataset.id;
    renderObserve(); $('#noteText').focus();
  }));
  document.querySelectorAll('#eventTags [data-del]').forEach((b) => (b.onclick = guard(async () => { await api(`${S()}/tags/${b.dataset.del}`, { method: 'DELETE' }); if (state.selectedTagId === b.dataset.del) state.selectedTagId = null; await refresh(); })));
  const sel = s.eventTags.find((t) => t.id === state.selectedTagId);
  $('#noteTarget').innerHTML = sel ? `Attached to <b>${esc(sel.tag)}</b> at ${fmt(sel.t)}` : 'Not attached to a tag — stamped with the current clock. Click a tag to attach.';
  // observation_notes_1*
  const tagById = Object.fromEntries(s.eventTags.map((t) => [t.id, t]));
  $('#notes').innerHTML = s.observationNotes.length ? s.observationNotes.map((n) => `
    <li><span class="time">${fmt(n.t)}</span><span>${n.tagId && tagById[n.tagId] ? `<span class="tagchip">${esc(tagById[n.tagId].tag)}</span> ` : ''}${esc(n.text)}</span>
    <button class="x" data-deln="${n.id}" title="Delete note">×</button></li>`).join('') : '<li class="empty">No notes yet.</li>';
  document.querySelectorAll('[data-deln]').forEach((b) => (b.onclick = guard(async () => { await api(`${S()}/notes/${b.dataset.deln}`, { method: 'DELETE' }); await refresh(); })));
}

// P1 — [human assign]: tag_options_1* -> event_tags_1*
async function assignTag(tag) {
  const et = await post(`${S()}/tags`, { tag, t: clockNow() });
  state.selectedTagId = et.id;
  toast(`Tagged “${tag}” at ${fmt(et.t)}`);
  await refresh();
}
$('#addOption').onsubmit = guard(async (e) => {
  e.preventDefault();
  const v = $('#newOption').value.trim();
  if (!v) return;
  await post(S(), { tagOptions: [...state.session.tagOptions, v] }, 'PATCH');
  $('#newOption').value = '';
  await refresh();
});

// P2 — [human specify]: event_tags_1* -> event_tags_1* + observation_notes_1*
async function specifyNote(text, tagId) {
  await post(`${S()}/notes`, { text, tagId, t: clockNow() });
  $('#noteText').value = '';
  await refresh();
}
$('#noteForm').onsubmit = guard(async (e) => { e.preventDefault(); await specifyNote($('#noteText').value, state.selectedTagId); });
$('#noteDetach').onclick = () => { state.selectedTagId = null; renderObserve(); };

// ================= DATA =================
async function upload(kind, file, extra = '') {
  const r = await fetch(`${S()}/upload/${kind}?filename=${encodeURIComponent(file.name)}${extra}`, { method: 'POST', body: file });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
const autoTools = async () => { await post(`${S()}/run/tools`); state.pendingPolls = 3; setTimeout(guard(refresh), 300); };
$('#upPositions').onchange = guard(async (e) => { await upload('positions', e.target.files[0]); toast('Position data uploaded'); await autoTools(); });
$('#upAudio').onchange = guard(async (e) => { for (const f of e.target.files) await upload('audio', f); toast(`${e.target.files.length} audio stream(s) uploaded`); await autoTools(); });
$('#upTranscript').onchange = guard(async (e) => { for (const f of e.target.files) await upload('transcript', f); toast('Transcripts uploaded'); });
$('#upLayout').onchange = guard(async (e) => { await upload('layout', e.target.files[0]); toast('Ward layout uploaded'); await autoTools(); });
$('#upVideo').onchange = guard(async (e) => { toast('Uploading video…'); await upload('video', e.target.files[0]); toast('Video uploaded'); await refresh(); });
$('#videoOffset').onchange = guard(async (e) => { await post(S(), { videoOffset: +e.target.value }, 'PATCH'); await refresh(); });
$('#saveLayout').onclick = guard(async () => {
  let l; try { l = JSON.parse($('#layoutJson').value); } catch { throw new Error('Layout is not valid JSON'); }
  await post(S(), { layout: l }, 'PATCH'); toast('Layout saved'); await autoTools();
});

const PROCS = [
  ['p3', 'P3 · Speech activity', 'tool_1 extract: audio streams → speech activity (voice activity detection)'],
  ['p4', 'P4 · Priority behaviours', 'tool_2 extract → translate: positions → time per zone → priority chart'],
  ['p5', 'P5 · Ward map', 'tool_2 compose: positions + speech activity + ward layout → ward map'],
  ['p6', 'P6 · Sociogram', 'tool_2 extract → translate: positions + speech → speaking interactions → sociogram'],
  ['p7', 'P7 · Communication network', 'model_1 transcribe → model_2 code utterances → co-occurrences → network (calls the model)'],
];
$('#runTools').onclick = guard(async () => { await autoTools(); });

function renderData() {
  const s = state.session;
  $('#stPositions').textContent = s.files.positions ? 'uploaded' : 'missing';
  $('#stAudio').textContent = s.files.audio.length ? s.files.audio.map((a) => a.nurse).join(', ') : 'missing';
  $('#stLayout').textContent = s.files.layoutImage ? 'uploaded' : 'none (zones drawn)';
  $('#stVideo').textContent = s.files.video ? 'uploaded' : 'none';
  if (document.activeElement !== $('#layoutJson')) $('#layoutJson').value = JSON.stringify(s.layout, null, 2);
  if (document.activeElement !== $('#videoOffset')) $('#videoOffset').value = s.videoOffset || 0;
  $('#procs').innerHTML = PROCS.map(([id, name, desc]) => {
    const st = s.status[id] || { state: 'idle', message: '' };
    return `<div class="proc"><div><b>${name}</b><div class="hint">${desc}</div><div class="status ${st.state}">${st.state}${st.message ? ' — ' + esc(st.message) : ''}</div></div>
      <button data-run="${id}" ${st.state === 'running' ? 'disabled' : ''}>${st.state === 'done' || st.state === 'warning' ? 'Re-run' : 'Run'}</button></div>`;
  }).join('');
  document.querySelectorAll('[data-run]').forEach((b) => (b.onclick = guard(async () => {
    await post(`${S()}/run/${b.dataset.run}`);
    state.pendingPolls = 3;
    setTimeout(guard(refresh), 300);
  })));
  const d = s.derived;
  let html = '';
  if (d.speechActivity) {
    const per = {};
    for (const r of d.speechActivity) { per[r.nurse] ||= { n: 0, sec: 0 }; per[r.nurse].n++; per[r.nurse].sec += r.end - r.start; }
    html += table('speech_activity — per nurse', ['Nurse', 'Segments', 'Talk time (s)'], Object.entries(per).map(([k, v]) => [k, v.n, v.sec.toFixed(1)]));
  }
  if (d.priorityBehaviours) html += table('priority_behaviours', ['Nurse', 'Zone', 'Seconds', 'Share'], d.priorityBehaviours.map((r) => [r.nurse, (r.priority ? '★ ' : '') + r.zone, r.seconds, `${Math.round(r.share * 100)}%`]));
  if (d.speakingInteractions) html += table('speaking_interactions', ['Speaker', 'Near', 'Seconds'], d.speakingInteractions.map((r) => [r.from, r.to, r.seconds]));
  if (d.transcripts) {
    const code = Object.fromEntries((d.speechCodes || []).map((c) => [c.utteranceId, c.code]));
    html += table('transcripts + speech_codes', ['Time', 'Nurse', 'Utterance', 'Code'], d.transcripts.map((u) => [fmt(u.start), u.nurse, u.text, code[u.id] || (d.speechCodes ? '— (uncoded)' : '…')]));
  }
  if (d.codeCooccurrences) html += table('code_cooccurrences', ['Code A', 'Code B', 'Count'], d.codeCooccurrences.edges.map((e) => [e.a, e.b, e.count]));
  $('#dataTables').innerHTML = html;
}
function table(title, head, rows) {
  return `<details class="tbl"><summary>${esc(title)} <span class="hint">(${rows.length} rows)</span></summary><div class="scroll"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

// ================= DEBRIEF =================
function duration() {
  const s = state.session;
  const ends = [s.duration || 0, ...(s.derived.speechActivity || []).map((x) => x.end), ...s.eventTags.map((t) => t.t + 10)];
  return Math.max(60, ...ends);
}

function renderTimeline() {
  const s = state.session;
  const D = duration();
  const W = Math.max(600, $('#timeline').clientWidth || 900);
  const nurses = [...new Set((s.derived.speechActivity || []).map((r) => r.nurse))].sort();
  const L = 60, R = 16, top = 34, lane = 14;
  const H = top + nurses.length * lane + 28;
  const x = (t) => L + (t / D) * (W - L - R);
  const iv = s.derived.visuals.v2?.interval;
  let g = '';
  for (let t = 0; t <= D; t += D > 900 ? 120 : 30) g += `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${H - 22}" stroke="#eef0f4"/><text x="${x(t)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#8a92a3">${fmt(t)}</text>`;
  nurses.forEach((n, i) => {
    const y = top + i * lane;
    g += `<text x="${L - 6}" y="${y + 10}" font-size="10" text-anchor="end" fill="#3a4252">${esc(n)}</text>`;
    for (const r of s.derived.speechActivity.filter((q) => q.nurse === n)) g += `<rect x="${x(r.start)}" y="${y + 2}" width="${Math.max(1, x(r.end) - x(r.start))}" height="${lane - 5}" fill="${COLORS[i % COLORS.length]}" opacity="0.75"/>`;
  });
  if (iv) g += `<rect x="${x(iv.start)}" y="${top - 30}" width="${x(iv.end) - x(iv.start)}" height="${H - top + 8}" fill="#ffd54a" opacity="0.28" stroke="#d4a800"/>`;
  s.eventTags.forEach((t, i) => {
    g += `<g class="tlTag" data-id="${t.id}" style="cursor:pointer"><line x1="${x(t.t)}" x2="${x(t.t)}" y1="${top - 22}" y2="${H - 22}" stroke="#d0342c" stroke-width="1.5"/><rect x="${x(t.t) - 2}" y="${top - 30 + (i % 2) * 11}" width="${Math.min(150, t.tag.length * 5.6 + 8)}" height="12" rx="3" fill="#d0342c"/><text x="${x(t.t) + 2}" y="${top - 21 + (i % 2) * 11}" font-size="9" fill="#fff">${esc(t.tag)}</text><title>${esc(`${fmt(t.t)} ${t.tag}`)}</title></g>`;
  });
  $('#timeline').innerHTML = `<svg id="tlsvg" width="100%" viewBox="0 0 ${W} ${H}" style="user-select:none">${g}<rect id="brush" y="${top - 30}" height="${H - top + 8}" fill="#2a6fdb" opacity="0.15" width="0"/></svg>`;
  if (!nurses.length) $('#timeline').insertAdjacentHTML('beforeend', '<div class="hint">Run P3 to show speech activity lanes.</div>');
  const svg = $('#tlsvg');
  const toT = (ev) => { const b = svg.getBoundingClientRect(); const px = ((ev.clientX - b.left) / b.width) * W; return Math.max(0, Math.min(D, ((px - L) / (W - L - R)) * D)); };
  let drag = null;
  svg.onpointerdown = (ev) => {
    const tagEl = ev.target.closest('.tlTag');
    if (tagEl) { // click a tag: interval from this tag to the next one
      const i = s.eventTags.findIndex((t) => t.id === tagEl.dataset.id);
      const a = s.eventTags[i], b = s.eventTags[i + 1];
      guard(selectInterval)({ start: a.t, end: b ? b.t : D, source: 'tag', label: a.tag });
      return;
    }
    drag = { a: toT(ev) }; svg.setPointerCapture(ev.pointerId);
  };
  svg.onpointermove = (ev) => {
    if (!drag) return;
    drag.b = toT(ev);
    const br = $('#brush');
    br.setAttribute('x', x(Math.min(drag.a, drag.b))); br.setAttribute('width', Math.abs(x(drag.b) - x(drag.a)));
  };
  svg.onpointerup = () => {
    if (drag && drag.b !== undefined && Math.abs(drag.b - drag.a) >= 3) guard(selectInterval)({ start: Math.min(drag.a, drag.b), end: Math.max(drag.a, drag.b), source: 'brush' });
    drag = null;
  };
  $('#intervalLabel').textContent = iv ? `Interval ${fmt(iv.start)}–${fmt(iv.end)}${iv.label ? ' · ' + iv.label : ''}` : 'No interval selected';
  const notes = iv ? s.observationNotes.filter((n) => n.t >= iv.start && n.t <= iv.end) : [];
  $('#intervalNotes').innerHTML = notes.length ? `<b>Your notes in this interval:</b> ${notes.map((n) => `<span class="note">${fmt(n.t)} — ${esc(n.text)}</span>`).join(' ')}` : '';
}

// P8 — [human select] interval_1 → [tool_2 select] → *_2 visuals + video_excerpt_1
async function selectInterval(iv) {
  await post(`${S()}/interval`, iv);
  state.mode = 'v2';
  await refresh();
}
$('#clearInterval').onclick = guard(async () => { await api(`${S()}/interval`, { method: 'DELETE' }); state.mode = 'v1'; await refresh(); });

document.querySelectorAll('#modeSeg button').forEach((b) => (b.onclick = () => { state.mode = b.dataset.mode; renderDebrief(); }));

function renderDebrief() {
  if (!state.session) return;
  renderTimeline();
  const s = state.session;
  const v = state.mode === 'v1' ? s.derived.visuals.v1 : s.derived.visuals.v2;
  document.querySelectorAll('#modeSeg button').forEach((b) => { b.classList.toggle('active', b.dataset.mode === state.mode); if (b.dataset.mode === 'v2') b.disabled = !s.derived.visuals.v2; });
  const picked = state.picked[state.mode];
  $('#vizGrid').innerHTML = VIZ.map(([id, title]) => {
    const svg = v && v[id];
    return `<figure class="viz ${picked.has(id) ? 'picked' : ''}" data-viz="${id}">
      <figcaption><label><input type="checkbox" data-pick="${id}" ${picked.has(id) ? 'checked' : ''} ${svg ? '' : 'disabled'}/> ${title}</label></figcaption>
      <div class="svgbox">${svg || `<div class="empty">${state.mode === 'v2' && !v ? 'Select an interval on the timeline' : 'Not computed yet — see Data & analysis'}</div>`}</div>
    </figure>`;
  }).join('');
  document.querySelectorAll('[data-pick]').forEach((c) => (c.onchange = () => { c.checked ? picked.add(c.dataset.pick) : picked.delete(c.dataset.pick); renderDebrief(); }));
  document.querySelectorAll('.viz .svgbox').forEach((b) => (b.onclick = () => {
    const id = b.parentElement.dataset.viz; if (!v || !v[id]) return;
    picked.has(id) ? picked.delete(id) : picked.add(id); renderDebrief();
  }));
  $('#selCount').textContent = `${picked.size} selected for projection (${state.mode === 'v1' ? 'overview' : 'filtered'})`;
  $('#projectViz').disabled = !picked.size;
  renderVideo();
}

let currentVideoKey = '';
function renderVideo() {
  const s = state.session;
  const ex = s.derived.videoExcerpt;
  const key = s.files.video ? `${state.sessionId}|${ex ? ex.start + '-' + ex.end : 'full'}` : 'none';
  $('#projectVideo').disabled = !ex;
  if (key === currentVideoKey) return;
  currentVideoKey = key;
  if (!s.files.video) { $('#videoBox').innerHTML = '<div class="empty">No simulation video uploaded (Data &amp; analysis tab).</div>'; return; }
  // video_excerpt_1 — the video bounded to the interval
  $('#videoBox').innerHTML = `<video id="vid" controls preload="metadata" src="${S()}/files/video#t=${ex ? `${ex.start},${ex.end}` : (s.videoOffset || 0)}"></video>
    <div class="hint">${ex ? `Excerpt ${fmt(ex.start)}–${fmt(ex.end)} of the recording` : 'Full recording — select an interval to cut an excerpt'}</div>`;
  if (ex) {
    const vid = $('#vid');
    vid.ontimeupdate = () => { if (vid.currentTime >= ex.end) { vid.pause(); vid.currentTime = ex.start; } };
  }
}

// P9 / P10 — [human select] overview/filtered_visualisations_1* → [tool_2 execute] → projected_*
$('#projectViz').onclick = guard(async () => {
  const kind = state.mode === 'v1' ? 'overview' : 'filtered';
  await post('/api/projector', { sessionId: state.sessionId, kind, items: [...state.picked[state.mode]] });
  toast(`Projecting ${state.picked[state.mode].size} ${kind} view(s)`);
});
// P11 — [human select] chosen_video_1 → [tool_2 execute] → projected_video_1
$('#projectVideo').onclick = guard(async () => { await post('/api/projector', { sessionId: state.sessionId, kind: 'video' }); toast('Projecting video excerpt'); });
$('#projClear').onclick = guard(async () => { await post('/api/projector', { kind: 'clear' }); });

const es = new EventSource('/api/projector/stream');
es.onmessage = (m) => {
  const p = JSON.parse(m.data);
  $('#projStatus').textContent = p.kind === 'idle' ? 'idle (blank)' : p.kind === 'video' ? `video excerpt ${fmt(p.video.start)}–${fmt(p.video.end)}` : `${p.kind}: ${p.items.map((i) => i.title).join(', ')}`;
};

window.addEventListener('resize', () => state.session && renderTimeline());
fetch('/api/config').then((r) => r.json()).then((c) => (state.config = c));
guard(loadSessions)();
