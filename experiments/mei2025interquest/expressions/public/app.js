// System X frontend. Each section is named after the design representation it shows.
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ui = {
  state: null,          // server state: knowledgeVersions, historyVersions, sessions
  viewVersion: null,    // which user_knowledge version is shown
  highlight: { changed: [], added: [] },
  session: null,        // current search session (search_task, interests, results_table …)
  ratings: {},          // per-row 👍/👎 for search_feedback
};

// ---------- streaming helper (NDJSON) ----------
async function streamProcess(url, body, onEvent) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const ev = JSON.parse(line);
      trace(url, ev);
      if (ev.error) throw new Error(ev.error);
      onEvent(ev);
    }
  }
}
async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

function trace(url, ev) {
  if (ev.status === 'running' || ev.done) return;
  const li = document.createElement('li');
  const proc = url.includes('onboarding') ? 'P1' : url.includes('clarify') ? 'P3' : url.includes('explore') ? 'P4' : url.includes('feedback') ? 'P5' : 'P2';
  li.innerHTML = ev.error ? `<b>${proc}</b> <span class="err">error: ${esc(ev.error)}</span>`
    : `<details><summary><b>${proc}</b> [${esc(ev.step)}] → <code>${esc(ev.id)}</code></summary><pre>${esc(JSON.stringify(ev.data, null, 2))}</pre></details>`;
  $('#trace').prepend(li);
}

// ---------- profile: user_knowledge* and task_histories* ----------
async function loadState() {
  ui.state = await (await fetch('/api/state')).json();
  if (ui.viewVersion == null || ui.viewVersion > latestVersion()) ui.viewVersion = latestVersion();
  renderProfile();
  return ui.state;
}
const latestVersion = () => ui.state.knowledgeVersions.at(-1)?.version ?? 0;

function renderProfile() {
  const { knowledgeVersions, historyVersions, sessions } = ui.state;
  const sel = $('#knowledge-version');
  sel.innerHTML = knowledgeVersions.map((v) => `<option value="${v.version}" ${v.version === ui.viewVersion ? 'selected' : ''}>v${v.version}${v.version === latestVersion() ? ' (current)' : ''}</option>`).reverse().join('');
  const kv = knowledgeVersions.find((v) => v.version === ui.viewVersion);
  $('#knowledge-reason').textContent = kv ? `Version ${kv.version} · ${kv.reason} · ${new Date(kv.createdAt).toLocaleString()}` : 'Nothing yet — complete the onboarding survey.';
  const isLatest = ui.viewVersion === latestVersion();
  $('#knowledge').innerHTML = (kv?.items ?? []).map((k) => {
    const cls = isLatest && ui.highlight.added.includes(k.id) ? 'added' : isLatest && ui.highlight.changed.includes(k.id) ? 'changed' : '';
    return `<li class="${cls}" title="source: ${esc(k.source)}">
      <div class="k-statement">${esc(k.statement)}</div>
      <div class="k-meta"><span class="chip">${esc(k.topic)}</span><span class="chip src">${esc(k.source)}</span>
        <span class="conf" title="confidence ${k.confidence}"><span style="width:${Math.round(k.confidence * 100)}%"></span></span></div>
    </li>`;
  }).join('');
  const hist = historyVersions.at(-1)?.items ?? [];
  $('#histories').innerHTML = hist.slice().reverse().map((h) => `<li>
    <div><span class="chip ${h.source}">${h.source}</span> ${esc(h.task.query)}</div>
    <div class="muted small">${esc((h.interests ?? []).join(' · '))}${h.feedback ? ` · rated ${'★'.repeat(h.feedback.overall)}` : ''}</div></li>`).join('') || '<li class="muted small">No tasks yet.</li>';
  $('#sessions').innerHTML = sessions.slice().reverse().map((s) => `<li><a href="#" data-session="${s.id}">${esc(s.query)}</a>${s.hasFeedback ? ' <span class="muted small">✓ rated</span>' : ''}</li>`).join('') || '<li class="muted small">None yet.</li>';
}
$('#knowledge-version').addEventListener('change', (e) => { ui.viewVersion = Number(e.target.value); renderProfile(); });
$('#sessions').addEventListener('click', async (e) => {
  const id = e.target.dataset?.session;
  if (!id) return;
  e.preventDefault();
  const s = await (await fetch(`/api/session/${id}`)).json();
  openSession(s);
});

function flashKnowledge(diff) {
  ui.highlight = { changed: diff?.changed ?? [], added: diff?.added ?? [] };
  ui.viewVersion = null;
  return loadState();
}

// ---------- process 1: onboarding ----------
async function showOnboarding() {
  const survey = await (await fetch('/api/survey')).json();
  $('#survey-title').textContent = survey.title;
  const prev = ui.state?.initialPreferences ?? [];
  $('#survey-questions').innerHTML = survey.questions.map((q) => `<fieldset><legend>${esc(q.text)} <span class="muted small">${q.multi ? 'choose any' : 'choose one'}</span></legend>
    ${q.options.map((o) => `<label class="opt"><input type="${q.multi ? 'checkbox' : 'radio'}" name="${q.id}" value="${esc(o)}" ${prev.some((p) => p.questionId === q.id && p.value === o) ? 'checked' : ''}/> ${esc(o)}</label>`).join('')}
  </fieldset>`).join('');
  $('#onboarding').classList.remove('hidden');
}
$('#onboarding-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const selections = {};
  for (const input of e.target.querySelectorAll('input:checked')) (selections[input.name] ??= []).push(input.value);
  if (!Object.keys(selections).length) { $('#onboarding-status').textContent = 'Pick at least one option.'; return; }
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  $('#onboarding-status').innerHTML = '<span class="spinner"></span> Building your profile…';
  try {
    await streamProcess('/api/onboarding', { selections }, (ev) => {
      if (ev.step === 'tool_3 compose') $('#onboarding-status').innerHTML = '<span class="spinner"></span> Inferring what this says about you…';
    });
    $('#onboarding').classList.add('hidden');
    ui.highlight = { changed: [], added: [] };
    ui.viewVersion = null;
    await loadState();
  } catch (err) {
    $('#onboarding-status').innerHTML = `<span class="err">${esc(err.message)}</span> — try again.`;
  } finally { btn.disabled = false; }
});
$('#redo-onboarding').addEventListener('click', showOnboarding);
$('#reset').addEventListener('click', async () => {
  if (!confirm('Delete all knowledge, histories and searches?')) return;
  await postJson('/api/reset');
  location.reload();
});

// ---------- process 2: search ----------
const STEP_LABELS = {
  'model_1 translate': 'Understanding your request',
  'model_2 match': 'Matching similar past tasks',
  'model_1 select': 'Picking what I know that matters',
  'model_1 generate': 'Inferring your unstated interests',
  'tool_1 execute': 'Searching the web and fetching pages',
  'tool_1 extract': 'Extracting item information',
  'tool_1 compose': 'Building the comparison table',
};
function renderSteps(statuses) {
  $('#steps').innerHTML = Object.entries(STEP_LABELS).map(([k, label]) => {
    const s = statuses[k] || 'pending';
    return `<span class="step ${s}">${s === 'running' ? '<span class="spinner"></span>' : s === 'done' ? '✓' : '·'} ${label}</span>`;
  }).join('');
}

$('#search-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = $('#search-query').value.trim();
  if (!query) return;
  if (!latestVersion() && !confirm('You have not done the onboarding survey yet. Search anyway?')) return;
  resetSearchView();
  const statuses = {};
  renderSteps(statuses);
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  ui.session = { query };
  try {
    await streamProcess('/api/search', { query }, (ev) => {
      if (ev.step === 'start') { ui.session.id = ev.data.sessionId; return; }
      statuses[ev.step] = ev.status === 'running' ? 'running' : 'done';
      renderSteps(statuses);
      if (ev.id === 'search_task_1') {
        ui.session.searchTask = ev.data;
        renderTask();
        startClarification(); // process 3 starts as soon as search_task_1 exists
      }
      if (ev.id === 'related_tasks_1') ui.session.relatedTasks = ev.data;
      if (ev.id === 'relevant_knowledge_1') { ui.session.relevantKnowledge = ev.data; renderTask(); }
      if (ev.id === 'inferred_interests_1') { ui.session.interests = ev.data; renderInterests(); }
      if (ev.id === 'results_table_1') { ui.session.resultsTable = ev.data; renderResults(); }
    });
  } catch (err) {
    $('#steps').insertAdjacentHTML('beforeend', `<div class="err">Search failed: ${esc(err.message)}</div>`);
  } finally {
    btn.disabled = false;
    loadState();
  }
});

function resetSearchView() {
  for (const id of ['#task', '#interests', '#results', '#feedback', '#feedback-result']) { $(id).classList.add('hidden'); $(id).innerHTML = ''; }
  $('#questions').innerHTML = '';
  $('#questions-empty').classList.remove('hidden');
  $('#question-actions').classList.add('hidden');
  ui.ratings = {};
}

function renderTask() {
  const t = ui.session.searchTask;
  if (!t) return;
  const rk = ui.session.relevantKnowledge ?? [];
  const rt = ui.session.relatedTasks ?? [];
  $('#task').classList.remove('hidden');
  $('#task').innerHTML = `<h3>Search task <span class="muted small">${esc(t.domain)} · ${esc(t.itemType)}</span></h3>
    ${t.constraints.length ? `<div><b>Must have:</b> ${t.constraints.map((c) => `<span class="chip strong">${esc(c)}</span>`).join('')}</div>` : ''}
    <div><b>Compare on:</b> ${t.criteria.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
    <div class="muted small"><b>Keywords:</b> ${esc(t.keywords.join(', '))}</div>
    ${rk.length ? `<div class="small"><b>Using what I know:</b> ${rk.map((r) => `<span class="chip k" title="${esc(r.reason)}">${esc(r.statement)}</span>`).join('')}</div>` : ''}
    ${rt.length ? `<div class="muted small"><b>Similar past tasks:</b> ${rt.length}</div>` : ''}`;
}

function renderInterests() {
  const ints = ui.session.interests ?? [];
  $('#interests').classList.remove('hidden');
  $('#interests').innerHTML = `<b>I think you'll also care about:</b> ${ints.map((i) => `<span class="chip interest">${esc(i)}</span>`).join('')}`;
}

function renderResults() {
  const tbl = ui.session.resultsTable;
  const el = $('#results');
  el.classList.remove('hidden');
  if (!tbl.rows.length) { el.innerHTML = '<p class="err">No web results could be retrieved. Try rephrasing your search.</p>'; return; }
  const done = !!ui.session.feedback;
  el.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th></th>${tbl.columns.map((c) => `<th class="${c.kind}">${esc(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${tbl.rows.map((r) => `<tr data-row="${r.id}">
      <td class="rate">${['up', 'down'].map((v) => `<button type="button" class="rate-btn ${ui.ratings[r.id] === v ? 'on' : ''}" data-row="${r.id}" data-v="${v}" ${done ? 'disabled' : ''}>${v === 'up' ? '👍' : '👎'}</button>`).join('')}</td>
      ${tbl.columns.map((c) => {
        if (c.key === 'title') return `<td class="item"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a><div class="muted small">${esc(r.description).slice(0, 140)}</div></td>`;
        if (c.kind === 'fixed') return `<td>${esc(r[c.key] ?? '—')}</td>`;
        const v = r.cells?.[c.key];
        return `<td class="${c.kind} ${v ? '' : 'none'}">${v ? esc(v) : '—'}</td>`;
      }).join('')}
    </tr>`).join('')}</tbody></table></div>`;
  el.querySelectorAll('.rate-btn').forEach((b) => b.addEventListener('click', () => {
    const { row, v } = b.dataset;
    ui.ratings[row] = ui.ratings[row] === v ? undefined : v;
    if (!ui.ratings[row]) delete ui.ratings[row];
    renderResults();
  }));
  renderFeedbackForm();
}

// ---------- process 5: feedback ----------
function renderFeedbackForm() {
  const f = $('#feedback');
  f.classList.remove('hidden');
  if (ui.session.feedback) {
    f.innerHTML = `<p class="muted">You rated this search ${'★'.repeat(ui.session.feedback.overall)}. ${esc(ui.session.feedback.comment)}</p>`;
    return;
  }
  if (f.dataset.session === ui.session.id && f.innerHTML) return;
  f.dataset.session = ui.session.id;
  f.innerHTML = `<h3>How good were these results?</h3>
    <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="overall" value="${n}" required/><span>★</span></label>`).join('')}</div>
    <textarea name="comment" rows="2" placeholder="What was good or missing? (optional)"></textarea>
    <p class="muted small">Use 👍/👎 on rows to mark items you like or dislike.</p>
    <button type="submit" class="primary">Send feedback & update what you know</button>
    <span id="feedback-status" class="muted small"></span>`;
}
$('#feedback').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const feedback = { overall: Number(fd.get('overall')), comment: String(fd.get('comment') || ''), itemRatings: ui.ratings };
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  const status = $('#feedback-status');
  const out = $('#feedback-result');
  out.classList.remove('hidden');
  out.innerHTML = '';
  const labels = { 'tool_3 compose': 'Saving to task history', 'model_2 match': 'Matching related tasks', 'model_1 modify': 'Revising what I know', 'model_1 generate': 'Proposing new insights', 'model_1 evaluate': 'Checking how well-supported they are' };
  let diff = { changed: [], added: [] }, proposals = [], confidences = [], adopted = [];
  try {
    await streamProcess(`/api/session/${ui.session.id}/feedback`, feedback, (ev) => {
      if (ev.status === 'running') status.innerHTML = `<span class="spinner"></span> ${labels[ev.step] ?? ev.step}…`;
      if (ev.id === 'user_knowledge_3') diff = { changed: [...ev.data.changed], added: [] };
      if (ev.id === 'knowledge_proposals_1') proposals = ev.data;
      if (ev.id === 'proposal_confidences_1') confidences = ev.data;
      if (ev.id === 'user_knowledge_4') { adopted = ev.data.added; diff.added = adopted.map((a) => a.id); }
    });
    ui.session.feedback = feedback;
    status.textContent = '';
    out.innerHTML = `<h3>What I learned</h3>
      <p class="small">${diff.changed.length} existing item(s) revised · ${adopted.length} new item(s) adopted.</p>
      <ul class="proposals">${proposals.map((p, i) => {
        const c = confidences.find((x) => x.index === i);
        const ok = c && c.confidence >= 0.7;
        return `<li class="${ok ? 'adopted' : 'rejected'}"><span>${ok ? '✓' : '✗'}</span> ${esc(p.statement)} <span class="muted small">confidence ${c ? c.confidence.toFixed(2) : '—'}${c ? ' · ' + esc(c.reason) : ''}</span></li>`;
      }).join('') || '<li class="muted small">No new insights proposed.</li>'}</ul>`;
    renderResults();
    await flashKnowledge(diff);
  } catch (err) {
    status.innerHTML = `<span class="err">${esc(err.message)}</span>`;
    btn.disabled = false;
  }
});

// ---------- processes 3 and 4: questions ----------
function questionCard(kind) {
  $('#questions-empty').classList.add('hidden');
  const card = document.createElement('div');
  card.className = `qcard ${kind}`;
  card.innerHTML = `<div class="qkind">${kind === 'clarification' ? 'Clarifying question' : 'Getting to know you'}</div><div class="qbody"><span class="spinner"></span> <span class="qstatus">Thinking of a question…</span></div>`;
  $('#questions').prepend(card);
  return card;
}

async function startClarification() {
  if (!ui.session?.id) return;
  const card = questionCard('clarification');
  const sessionId = ui.session.id;
  let why = null;
  try {
    await streamProcess(`/api/session/${sessionId}/clarify`, {}, (ev) => {
      if (ev.id === 'question_candidates_1') card.querySelector('.qstatus').textContent = `Weighing ${ev.data.length} open questions…`;
      if (ev.id === 'question_target_1') why = ev.data;
      if (ev.id === 'clarification_question_1') renderQuestion(card, 'clarify', sessionId, ev.data, why);
    });
  } catch (err) { card.querySelector('.qbody').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  $('#question-actions').classList.remove('hidden');
}
async function startExploration() {
  if (!ui.session?.id) return;
  const card = questionCard('exploration');
  const sessionId = ui.session.id;
  try {
    await streamProcess(`/api/session/${sessionId}/explore`, {}, (ev) => {
      if (ev.id === 'exploratory_question_1') renderQuestion(card, 'explore', sessionId, ev.data, null);
    });
  } catch (err) { card.querySelector('.qbody').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
}
$('#ask-clarify').addEventListener('click', startClarification);
$('#ask-explore').addEventListener('click', startExploration);

function renderQuestion(card, path, sessionId, q, target) {
  const type = q.format === 'multi_choice' ? 'checkbox' : 'radio';
  card.querySelector('.qbody').innerHTML = `<form class="qform">
    <p class="qtext">${esc(q.text)}</p>
    ${target ? `<p class="muted small" title="entropy ${target.entropy} bits">Asking because I'm unsure about <b>${esc(target.attribute)}</b> (uncertainty ${target.entropy.toFixed(2)} bits)</p>` : ''}
    ${q.options.map((o) => `<label class="opt"><input type="${type}" name="sel" value="${esc(o)}"/> ${esc(o)}</label>`).join('')}
    <input name="text" placeholder="${q.options.length ? 'Anything to add? (optional)' : 'Your answer'}" ${q.options.length ? '' : 'required'}/>
    <div class="qbtns"><button class="primary" type="submit">Answer</button><button type="button" class="ghost skip">Skip</button></div>
  </form>`;
  const form = card.querySelector('form');
  form.querySelector('.skip').addEventListener('click', () => card.remove());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const answer = { selected: fd.getAll('sel').map(String), text: String(fd.get('text') || '') };
    if (!answer.selected.length && !answer.text.trim()) return;
    form.querySelector('button[type=submit]').disabled = true;
    form.insertAdjacentHTML('beforeend', '<p class="muted small"><span class="spinner"></span> Updating what I know…</p>');
    try {
      const r = await postJson(`/api/session/${sessionId}/${path}/${q.roundId}/answer`, answer);
      card.querySelector('.qbody').innerHTML = `<p class="qtext">${esc(q.text)}</p><p class="answer">→ ${esc([...answer.selected, answer.text].filter(Boolean).join('; '))}</p>
        <p class="muted small">Knowledge v${r.version}: ${r.diff.changed.length} revised, ${r.diff.added.length} added, ${r.diff.removed.length} removed.</p>`;
      card.classList.add('answered');
      await flashKnowledge(r.diff);
    } catch (err) {
      form.insertAdjacentHTML('beforeend', `<p class="err">${esc(err.message)}</p>`);
      form.querySelector('button[type=submit]').disabled = false;
    }
  });
}

// ---------- reopen a past search ----------
function openSession(s) {
  resetSearchView();
  $('#steps').innerHTML = `<span class="muted small">Past search from ${new Date(s.createdAt).toLocaleString()}</span>`;
  ui.session = s;
  $('#search-query').value = s.query;
  if (s.searchTask) renderTask();
  if (s.interests) renderInterests();
  if (s.resultsTable) renderResults();
  const rounds = [...(s.clarification ?? []), ...(s.exploration ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const r of rounds) {
    const card = questionCard(r.kind);
    if (r.answer) {
      card.classList.add('answered');
      card.querySelector('.qbody').innerHTML = `<p class="qtext">${esc(r.question.text)}</p><p class="answer">→ ${esc([...r.answer.selected, r.answer.text].filter(Boolean).join('; '))}</p>`;
    } else {
      renderQuestion(card, r.kind === 'clarification' ? 'clarify' : 'explore', s.id, { ...r.question, roundId: r.id }, r.target ? { ...r.target, entropy: Math.max(...r.scores) } : null);
    }
  }
  if (s.searchTask) $('#question-actions').classList.remove('hidden');
}

// ---------- boot ----------
(async () => {
  await loadState();
  if (!latestVersion()) showOnboarding();
})();
