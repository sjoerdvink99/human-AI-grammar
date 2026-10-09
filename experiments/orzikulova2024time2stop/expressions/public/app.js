// Single-page UI. Every human step of the design is a control here; comments name the step.
let S = null; // latest server snapshot
let tab = location.hash.slice(1) || 'setup';
let busy = ''; // label of a running model call
let draftApps = null; // monitored_apps being selected
let tdView = null; // training data rows being viewed
let note = '';

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (p) => `${Math.round(p * 100)}%`;
const LABEL_TEXT = { overuse: 'Overuse', not_overuse: 'Not overuse' };
const ACCESS_TEXT = { blocked: 'blocked', allowed: 'allowed' };
const CAT_COLOR = { social: '#e0567a', video: '#e2833a', game: '#8a63d2', messaging: '#3a9be2', news: '#6b7b8c', shopping: '#d2a63a', productivity: '#3aa57a', navigation: '#4aa0a0', music: '#c45ad2' };

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4000);
}
async function act(method, url, body, label) {
  try {
    if (label) { busy = label; render(); }
    S = await api(method, url, body);
  } catch (e) { toast(e.message); }
  finally { if (label) busy = ''; }
  render();
  return S;
}

// ---------------- Setup (process 1) ----------------
function viewSetup() {
  const selected = draftApps ?? S.monitored_apps;
  const lp = S.label_prompt;
  const sessions = lp ? lp.session_ids.map((id) => S.usage_context.find((u) => u.session_id === id)) : [];
  const nLabelled = Object.keys(S.overuse_labels).length;
  const train = S.jobs.train;
  return `
  <section class="card">
    <h2><span class="step">a</span>Choose the apps to monitor</h2>
    <p class="muted">Apps installed on your (simulated) phone. Pick the ones you think you might overuse.</p>
    <div class="app-pick">
      ${S.apps.map((a) => `<label class="chip ${selected.includes(a.name) ? 'on' : ''}">
        <input type="checkbox" data-app="${esc(a.name)}" ${selected.includes(a.name) ? 'checked' : ''}/>
        <span class="dot" style="background:${CAT_COLOR[a.category]}"></span>${esc(a.name)} <small>${a.category}</small></label>`).join('')}
    </div>
    <div class="row">
      <button id="select-apps" ${selected.length ? '' : 'disabled'}>Use these ${selected.length} apps</button>
      <span class="muted">Other users' data available: ${S.other_users_data.count} labelled sessions from ${S.other_users_data.users} users
      <button class="link" id="show-others">preview</button></span>
    </div>
    <div id="others-preview" hidden>${table(S.other_users_data.preview, ['source', 'app_category', 'location', 'hour_of_day', 'session_minutes', 'launches_last_hour', 'app_minutes_today', 'unlocks_today', 'label'])}</div>
  </section>

  ${lp ? `<section class="card">
    <h2><span class="step">b</span>Label some of your past sessions</h2>
    <p class="muted">${S.usage_context.length} sessions on monitored apps were found in the last 7 days of your phone's usage log, and features were extracted from each.</p>
    <blockquote>${esc(lp.text)}</blockquote>
    <p><b>${nLabelled}</b> of ${sessions.length} labelled</p>
    <div class="label-grid">
      ${sessions.map((u) => {
        const l = S.overuse_labels[u.session_id];
        return `<div class="session ${l ?? ''}">
          <div><span class="dot" style="background:${CAT_COLOR[u.category]}"></span><b>${esc(u.app)}</b> · ${esc(u.start_text)}</div>
          <div class="facts"><span>${u.minutes} min</span><span>at ${esc(u.location)}</span><span>${u.launches_last_hour}× opened in prior hour</span><span>${u.app_minutes_today} min earlier today</span></div>
          <div class="seg">
            <button data-label="overuse" data-sid="${u.session_id}" class="${l === 'overuse' ? 'sel bad' : ''}">Overuse</button>
            <button data-label="not_overuse" data-sid="${u.session_id}" class="${l === 'not_overuse' ? 'sel good' : ''}">Not overuse</button>
          </div></div>`;
      }).join('')}
    </div>
  </section>

  <section class="card">
    <h2><span class="step">c</span>Train your overuse model</h2>
    <p class="muted">Your labels are combined with other users' data, and a model is trained on the result.</p>
    <div class="row">
      <button id="train" ${nLabelled && train?.status !== 'running' ? '' : 'disabled'}>${S.model_versions.length ? 'Retrain from scratch' : 'Train model'}</button>
      ${trainStatus()}
    </div>
  </section>` : ''}`;
}

function trainStatus() {
  const j = S.jobs.train;
  if (j?.status === 'running') return `<span class="spinner"></span> Training model on training data v${j.training_data_version}… (this calls the model and can take a minute)`;
  if (j?.status === 'error') return `<span class="err">Training failed: ${esc(j.error)}</span> <button class="link" id="retry-train">retry</button>`;
  const mv = S.model_versions.at(-1);
  return mv ? `<span class="ok">✓ Model v${mv.version} ready</span> <a href="#monitor">Go to Monitor →</a>` : '';
}

// ---------------- Monitor (processes 2 + 3) ----------------
function viewMonitor() {
  const sim = S.sim;
  const mv = S.model_versions.at(-1);
  const active = S.rounds.find((r) => ['awaiting_feedback', 'awaiting_response'].includes(r.status));
  return `<div class="monitor">
  <div>
    <div class="phone">
      <div class="statusbar"><span>${esc(sim.clock_text.slice(11))}</span><span>${esc(sim.clock_text.slice(0, 10))}</span>
        <select id="loc">${S.locations.map((l) => `<option ${l === sim.location ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${sim.open ? `<div class="appscreen" style="--c:${CAT_COLOR[S.apps.find((a) => a.name === sim.open.app).category]}">
          <div class="appname">${esc(sim.open.app)}</div>
          <div class="big">${sim.clock - sim.open.started} min</div>
          <div class="muted">in this session${S.monitored_apps.includes(sim.open.app) ? ' · monitored' : ' · not monitored'}</div>
          <div class="feed">${Array.from({ length: 4 }, () => '<div></div>').join('')}</div>
          <button id="home" class="ghost">⌂ Home</button>
        </div>`
      : `<div class="home">${S.apps.map((a) => {
          const blk = sim.blocked[a.name];
          return `<button class="icon" data-open="${esc(a.name)}" ${blk ? 'disabled' : ''} title="${blk ? `Blocked for ${blk} min` : 'Open'}">
            <span class="tile" style="background:${CAT_COLOR[a.category]}">${esc(a.name[0])}${blk ? '<i>🔒</i>' : ''}</span>
            <span>${esc(a.name)}</span>${S.monitored_apps.includes(a.name) ? '<em title="monitored">●</em>' : ''}</button>`;
        }).join('')}</div>`}
      ${active ? interventionOverlay(active) : ''}
      ${busy ? `<div class="checking"><span class="spinner"></span> ${esc(busy)}</div>` : ''}
    </div>
    <div class="clock">
      <span class="muted">Let time pass:</span>
      ${[1, 5, 15, 60].map((m) => `<button class="ghost" data-adv="${m}" ${busy || active ? 'disabled' : ''}>+${m} min</button>`).join('')}
    </div>
    <div class="clock"><button id="check" ${sim.open && mv && !busy && !active ? '' : 'disabled'}>Check now</button>
      <span class="muted">Checks also run on their own after time passes while a monitored app is open.</span></div>
  </div>

  <div>
    <section class="card">
      <h2>Monitor</h2>
      ${!mv ? `<p class="warn">No model yet. Finish <a href="#setup">Setup</a> first.</p>` : `<p>Using <b>model v${mv.version}</b> (trained on data v${mv.training_data_version}). ${S.jobs.train?.status === 'running' ? '<span class="spinner"></span> retraining with your feedback…' : ''}</p>`}
      <p class="muted">Monitored: ${S.monitored_apps.map(esc).join(', ') || '—'}.
        ${Object.entries(sim.quiet).map(([a, m]) => `${esc(a)} quiet for ${m} min.`).join(' ')}
        ${Object.entries(sim.blocked).map(([a, m]) => `${esc(a)} blocked for ${m} min.`).join(' ')}</p>
    </section>
    <section class="card">
      <h2>Checks</h2>
      ${S.rounds.length ? `<ol class="rounds" reversed>${[...S.rounds].reverse().map(roundRow).join('')}</ol>` : '<p class="muted">No checks yet. Open a monitored app and let time pass.</p>'}
    </section>
    <section class="card">
      <h2>Recent sessions on this phone</h2>
      ${sim.recent.length ? table(sim.recent, ['app', 'start_text', 'minutes', 'location']) : '<p class="muted">None yet.</p>'}
    </section>
  </div></div>`;
}

function roundRow(r) {
  const p = r.overuse_prediction;
  const ctx = r.current_context;
  if (r.status === 'error') return `<li><span class="err">Check failed: ${esc(r.error)}</span></li>`;
  if (!p) return `<li><span class="spinner"></span> checking…</li>`;
  return `<li>
    <b>${esc(ctx.now_text.slice(11))}</b> ${esc(ctx.app)}, ${ctx.session_minutes} min →
    <span class="pill ${p.label === 'overuse' ? 'bad' : 'good'}">${LABEL_TEXT[p.label]} ${pct(p.probability)}</span>
    ${r.feedback ? ` · you said <span class="pill ${r.feedback === 'overuse' ? 'bad' : 'good'}">${LABEL_TEXT[r.feedback]}</span>` : ''}
    ${r.user_response ? ` · ${esc(r.user_response.action.replace('_', ' '))} → app ${ACCESS_TEXT[r.app_access]}` : ''}
    ${r.training_data_version_after ? ` · added to data v${r.training_data_version_after}` : ''}
    <span class="muted"> (model v${r.model_version})</span>
    ${r.user_response?.note ? `<div class="muted">“${esc(r.user_response.note)}”</div>` : ''}
  </li>`;
}

function interventionOverlay(r) {
  const iv = r.intervention;
  const max = Math.max(...r.explanations.map((e) => Math.abs(e.contribution)), 0.01);
  return `<div class="overlay"><div class="sheet">
    <h3>${esc(iv.message)}</h3>
    <p class="muted">Why we think so:</p>
    <ul class="explanations">${r.explanations.map((e) => `<li>
      <div class="exp-head"><span>${esc(e.text)}</span>
        <button class="link" data-why="${e.feature}">${openWhy.has(`${r.id}:${e.feature}`) ? 'hide' : 'Why?'}</button></div>
      <div class="bar"><div style="width:${(Math.abs(e.contribution) / max) * 100}%"></div></div>
      ${r.details[e.feature] && openWhy.has(`${r.id}:${e.feature}`) ? `<ul class="details">${r.details[e.feature].map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    </li>`).join('')}</ul>
    ${r.status === 'awaiting_feedback' ? `
      <p><b>Were you overusing ${esc(iv.app)} just now?</b></p>
      <div class="seg wide">
        <button data-fb="overuse">Yes, overuse</button>
        <button data-fb="not_overuse">No, this was fine</button>
      </div>` : `
      <p><b>What do you want to do?</b> <span class="muted">(you said: ${LABEL_TEXT[r.feedback]})</span></p>
      <textarea id="note" placeholder="Optional note, e.g. 'waiting for a friend'">${esc(note)}</textarea>
      <div class="stack">${iv.options.map((o) => `<button data-resp="${o.action}" class="${o.action === 'close_app' ? '' : 'ghost'}">${esc(o.label)}</button>`).join('')}</div>`}
  </div></div>`;
}
const openWhy = new Set();

// ---------------- History (process 4) ----------------
function viewHistory() {
  const h = S.app_usage_history;
  const n = Object.keys(S.retrospective_labels).length;
  return `<section class="card">
    <h2>Look back at your usage</h2>
    <p class="muted">Daily summaries per monitored app, taken from your usage context. Label each day to reflect on your habits.</p>
    <button id="build-history" ${S.usage_context.length ? '' : 'disabled'}>${h.length ? 'Rebuild history' : 'Build history'}</button>
    ${!S.usage_context.length ? '<span class="warn">Select monitored apps in Setup first.</span>' : ''}
    ${h.length ? `<p><b>${n}</b> of ${h.length} days labelled · ${Object.values(S.retrospective_labels).filter((l) => l === 'overuse').length} marked overuse</p>
    <table class="history"><thead><tr><th>Date</th><th>App</th><th>Sessions</th><th>Total</th><th>Longest</th><th>Late night</th><th>Your label</th></tr></thead><tbody>
    ${h.map((r) => {
      const l = S.retrospective_labels[r.id];
      return `<tr><td>${r.date}</td><td>${esc(r.app)}</td><td>${r.sessions}</td>
        <td><span class="minibar" style="width:${Math.min(120, r.total_minutes)}px"></span> ${r.total_minutes} min</td>
        <td>${r.longest_session} min</td><td>${r.late_night_minutes} min</td>
        <td class="seg"><button data-hl="overuse" data-hid="${esc(r.id)}" class="${l === 'overuse' ? 'sel bad' : ''}">Overused</button><button data-hl="not_overuse" data-hid="${esc(r.id)}" class="${l === 'not_overuse' ? 'sel good' : ''}">Fine</button></td></tr>`;
    }).join('')}</tbody></table>` : ''}
  </section>`;
}

// ---------------- Model ----------------
function viewModel() {
  const mv = S.model_versions.at(-1);
  let weights = '';
  if (mv) {
    const m = mv.model;
    const entries = [
      ...Object.entries(m.numeric_weights).map(([f, w]) => [S.feature_names[f], w]),
      ...Object.entries(m.categorical_weights.app_category).map(([c, w]) => [`app type = ${c}`, w]),
      ...Object.entries(m.categorical_weights.location).map(([c, w]) => [`location = ${c}`, w]),
    ];
    const max = Math.max(...entries.map(([, w]) => Math.abs(w)), 0.01);
    weights = `<table class="weights">${entries.map(([n, w]) => `<tr><td>${esc(n)}</td><td class="wbar"><div class="${w >= 0 ? 'pos' : 'neg'}" style="width:${(Math.abs(w) / max) * 50}%"></div></td><td>${w.toFixed(2)}</td></tr>`).join('')}</table>
    <p class="muted">Intercept ${m.intercept.toFixed(2)} · threshold ${m.threshold}. Bars to the right push toward overuse. ${esc(m.notes)}</p>
    <details><summary>Formal model (JSON)</summary><pre>${esc(JSON.stringify(m, null, 2))}</pre></details>`;
  }
  return `<section class="card"><h2>Overuse model ${mv ? `v${mv.version}` : ''}</h2>${mv ? weights : '<p class="muted">Not trained yet.</p>'}</section>
  <section class="card"><h2>Versions</h2>
    <table><thead><tr><th>Training data</th><th>Rows</th><th>Yours</th><th>Overuse</th><th>Note</th><th></th></tr></thead><tbody>
    ${S.training_data_versions.map((t) => `<tr><td>v${t.version}</td><td>${t.n_rows}</td><td>${t.n_own}</td><td>${t.n_overuse}</td><td>${esc(t.note)}</td><td><button class="link" data-td="${t.version}">view</button></td></tr>`).join('')}
    </tbody></table>
    <p class="muted">Models: ${S.model_versions.map((m) => `v${m.version} ← data v${m.training_data_version}`).join(' · ') || '—'}</p>
    ${tdView ? `<h3>Training data v${tdView.version} (your rows first, showing up to 150)</h3>${table(tdView.rows.slice(0, 150), ['source', 'app_category', 'location', 'hour_of_day', 'is_weekend', 'session_minutes', 'launches_last_hour', 'app_minutes_today', 'unlocks_today', 'label'])}` : ''}
  </section>`;
}

function table(rows, cols) {
  return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
  ${rows.map((r) => `<tr class="${r.source === 'me' ? 'mine' : ''}">${cols.map((c) => `<td>${c === 'label' ? `<span class="pill ${r[c] === 'overuse' ? 'bad' : 'good'}">${LABEL_TEXT[r[c]]}</span>` : esc(r[c])}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>`;
}

// ---------------- render + events ----------------
function render() {
  if (!S) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const v = { setup: viewSetup, monitor: viewMonitor, history: viewHistory, model: viewModel }[tab] ?? viewSetup;
  $('#view').innerHTML = v();
  const n = $('#note'); if (n) n.oninput = () => (note = n.value);
}

async function maybeAutoCheck() {
  if (S.check_due && !busy) await act('POST', '/api/p2/check', null, 'Checking your usage…');
}

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, a');
  if (!t) return;
  const d = t.dataset;
  if (d.tab) { location.hash = d.tab; return; }
  if (t.id === 'reset') { if (confirm('Start over? This clears all labels, models and history.')) { draftApps = null; tdView = null; await act('POST', '/api/reset'); } return; }
  // Process 1
  if (t.id === 'show-others') { const p = $('#others-preview'); p.hidden = !p.hidden; return; }
  if (t.id === 'select-apps') { await act('POST', '/api/p1/select', { apps: draftApps ?? S.monitored_apps }); draftApps = null; render(); return; }
  if (d.label && d.sid) { await act('POST', '/api/p1/label', { session_id: d.sid, label: S.overuse_labels[d.sid] === d.label ? null : d.label }); return; }
  if (t.id === 'train' || t.id === 'retry-train') { await act('POST', '/api/p1/train'); poll(); return; }
  // Simulator
  if (d.open) { await act('POST', '/api/sim/open', { app: d.open }); return; }
  if (t.id === 'home') { await act('POST', '/api/sim/close'); return; }
  if (d.adv) { await act('POST', '/api/sim/advance', { minutes: Number(d.adv) }); await maybeAutoCheck(); return; }
  // Process 2
  if (t.id === 'check') { await act('POST', '/api/p2/check', null, 'Checking your usage…'); return; }
  const active = S.rounds.find((r) => ['awaiting_feedback', 'awaiting_response'].includes(r.status));
  if (d.fb && active) { await act('POST', '/api/p2/feedback', { round_id: active.id, feedback: d.fb }); return; }
  if (d.resp && active) { await act('POST', '/api/p2/respond', { round_id: active.id, action: d.resp, note }); note = ''; render(); poll(); return; }
  // Process 3
  if (d.why && active) {
    const key = `${active.id}:${d.why}`;
    if (openWhy.has(key)) { openWhy.delete(key); render(); return; }
    openWhy.add(key);
    await act('POST', '/api/p3/detail', { round_id: active.id, feature: d.why });
    return;
  }
  // Process 4
  if (t.id === 'build-history') { await act('POST', '/api/p4/history'); return; }
  if (d.hl) { await act('POST', '/api/p4/label', { id: d.hid, label: S.retrospective_labels[d.hid] === d.hl ? null : d.hl }); return; }
  // Model tab
  if (d.td) { tdView = await api('GET', `/api/training-data?version=${d.td}`); render(); }
});

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  if (t.dataset.app) {
    const set = new Set(draftApps ?? S.monitored_apps);
    t.checked ? set.add(t.dataset.app) : set.delete(t.dataset.app);
    draftApps = S.apps.map((a) => a.name).filter((a) => set.has(a));
    render();
  }
  if (t.id === 'loc') await act('POST', '/api/sim/location', { location: t.value });
});

window.addEventListener('hashchange', () => { tab = location.hash.slice(1) || 'setup'; render(); });

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  while (S?.jobs?.train?.status === 'running') {
    await new Promise((r) => setTimeout(r, 2500));
    try { S = await api('GET', '/api/state'); } catch { /* keep polling */ }
    render();
  }
  polling = false;
}

S = await api('GET', '/api/state');
render();
poll();
