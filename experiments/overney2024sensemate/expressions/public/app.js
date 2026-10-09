// System X frontend. Names follow design.json identifiers.
const $ = (id) => document.getElementById(id);

const state = {
  db: null, // server state: snippets, codebook, human_themes, runs, decisions, accepted_themes, questions, answers, feedback
  snippetId: null, // snippet_1
  code: null, // code_1
  recId: null, // recommendation_1
  visibleRationale: null, // visible_rationale_1
  mode: null, // null | 'correct' (P7) | 'missed' (P9)
  missedTheme: null, // missed_theme_1
  pendingSelection: null, // corrected_rationale_1 or missed_theme_rationale_1, before submit
  loading: new Set(), // snippet ids with a model run in flight
  error: {},
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const snippet = () => state.db.snippets.find((s) => s.id === state.snippetId);
const run = () => state.db.runs[state.snippetId];
const recommendations = () => run()?.recommendations ?? [];
const recommendation = () => recommendations().find((r) => r.id === state.recId);
const humanThemes = () => state.db.human_themes[state.snippetId] ?? [];

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), 3000);
}

// ---------- P1 [human select]: snippet ----------
function selectSnippet(id) {
  Object.assign(state, { snippetId: id, recId: null, visibleRationale: null, mode: null, missedTheme: null, pendingSelection: null });
  render();
}

// ---------- P1 [human assign]: human_themes_1* ----------
async function toggleHumanTheme(name, on) {
  const set = new Set(humanThemes());
  on ? set.add(name) : set.delete(name);
  const { human_themes } = await api('/api/human_themes', { snippetId: state.snippetId, themes: [...set] });
  state.db.human_themes[state.snippetId] = human_themes;
  render();
}

// ---------- P2 [human select] code_1 -> [tool extract] ----------
async function selectCode(name) {
  state.code = name;
  const { code_definition, code_example } = await api('/api/code', { code: name });
  $('code-name').textContent = name;
  $('code-definition').textContent = code_definition;
  $('code-example').textContent = code_example;
  $('code-detail').hidden = false;
  renderCodebook();
}

// ---------- P3 model_1 translate -> model_2 extract -> model_2 assign -> tool compose ----------
async function requestRecommendations() {
  const id = state.snippetId;
  state.loading.add(id);
  delete state.error[id];
  render();
  try {
    state.db.runs[id] = await api('/api/recommend', { snippetId: id });
    delete state.db.decisions[id];
    delete state.db.questions[id];
    delete state.db.answers[id];
    if (state.snippetId === id) Object.assign(state, { recId: null, visibleRationale: null, mode: null });
  } catch (e) {
    state.error[id] = e.message;
  } finally {
    state.loading.delete(id);
    render();
  }
}

// ---------- P4 [human select]: recommendation_1 ----------
function selectRecommendation(recId) {
  if (state.recId === recId) return;
  Object.assign(state, { recId, visibleRationale: null, mode: null, pendingSelection: null });
  render();
}

// ---------- P4 [human evaluate] -> P5 [tool assign] + P8 [tool compose] ----------
async function decide(decision) {
  const sid = state.snippetId;
  const r = await api('/api/decision', { snippetId: sid, recId: state.recId, decision });
  (state.db.decisions[sid] ??= {})[state.recId] = r.decision;
  state.db.accepted_themes[sid] = r.accepted_themes;
  (state.db.questions[sid] ??= {})[state.recId] = r.questions;
  if (state.db.answers[sid]) delete state.db.answers[sid][state.recId];
  render();
}

// ---------- P8 [human evaluate]: answers_1* ----------
async function answer(i, value) {
  const sid = state.snippetId;
  const n = state.db.questions[sid][state.recId].length;
  const current = state.db.answers[sid]?.[state.recId] ?? Array(n).fill(null);
  current[i] = value;
  const { answers } = await api('/api/answers', { snippetId: sid, recId: state.recId, answers: current });
  (state.db.answers[sid] ??= {})[state.recId] = answers;
  render();
}

// ---------- P6 [human select] visible_rationale_1 -> [tool translate] rationale_view_1 ----------
function selectRationale(span) {
  state.visibleRationale = state.visibleRationale === span ? null : span;
  state.mode = null;
  state.pendingSelection = null;
  render();
}

/** [tool translate]: snippet text + span -> highlighted HTML (rationale_view_1) */
function renderRationaleView(text, span, cls = 'rationale') {
  const i = span ? text.indexOf(span) : -1;
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<mark class="${cls}">${esc(span)}</mark>${esc(text.slice(i + span.length))}`;
}

// ---------- P7 [human modify] corrected_rationale_1 / P9 [human select] missed_theme_rationale_1 ----------
function startCorrection() {
  state.mode = 'correct';
  state.pendingSelection = null;
  render();
  $('snippet-text').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function startMissed(theme) {
  Object.assign(state, { mode: 'missed', missedTheme: theme, pendingSelection: null, visibleRationale: null });
  render();
  $('snippet-text').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function onSnippetMouseUp() {
  if (!state.mode) return;
  const sel = window.getSelection();
  const text = sel ? sel.toString().trim() : '';
  if (!text) return;
  if (!snippet().text.includes(text)) {
    toast('Select text within the snippet only.');
    return;
  }
  state.pendingSelection = text;
  sel.removeAllRanges();
  render();
}

async function submitSelection() {
  const sid = state.snippetId;
  if (!state.pendingSelection) return;
  let fb;
  if (state.mode === 'correct') {
    // P7 [tool compose] -> rationale_feedback_1
    fb = await api('/api/rationale_feedback', {
      snippetId: sid,
      recId: state.recId,
      visible_rationale: state.visibleRationale,
      corrected_rationale: state.pendingSelection,
    });
    toast('Rationale correction saved.');
  } else if (state.mode === 'missed') {
    // P9 [tool compose] -> missed_theme_feedback_1
    fb = await api('/api/missed_theme_feedback', {
      snippetId: sid,
      missed_theme: state.missedTheme,
      missed_theme_rationale: state.pendingSelection,
    });
    toast(`Feedback on missed theme "${state.missedTheme}" saved.`);
  }
  state.db.feedback.push(fb);
  Object.assign(state, { mode: null, pendingSelection: null, missedTheme: null });
  render();
}

function cancelSelection() {
  Object.assign(state, { mode: null, pendingSelection: null, missedTheme: null });
  render();
}

// ---------- rendering ----------
function render() {
  renderSnippetList();
  renderCodebook();
  $('fb-count').textContent = state.db.feedback.length;
  const s = state.snippetId && snippet();
  $('empty-workspace').hidden = !!s;
  $('snippet-workspace').hidden = !s;
  if (!s) return;
  renderSnippet(s);
  renderHumanThemes();
  renderRecommendations();
  renderMissed();
}

function renderSnippetList() {
  $('snippet-list').innerHTML = state.db.snippets
    .map((s) => {
      const coded = (state.db.human_themes[s.id] ?? []).length + (state.db.accepted_themes[s.id] ?? []).length;
      return `<li data-id="${esc(s.id)}" class="${s.id === state.snippetId ? 'active' : ''}">
        <span class="snip-id">${esc(s.id)}${coded ? ` <span class="badge">${coded}</span>` : ''}${state.loading.has(s.id) ? ' <span class="spinner"></span>' : ''}</span>
        <span class="snip-text">${esc(s.text)}</span></li>`;
    })
    .join('');
}

function renderCodebook() {
  $('codebook-list').innerHTML = state.db.codebook.themes
    .map((t) => `<li><button data-code="${esc(t.name)}" class="${t.name === state.code ? 'active' : ''}">${esc(t.name)}</button></li>`)
    .join('');
}

function renderSnippet(s) {
  $('snippet-title').textContent = `Snippet ${s.id}`;
  let html;
  if (state.mode && state.pendingSelection) html = renderRationaleView(s.text, state.pendingSelection, 'pending');
  else if (state.mode === 'missed') html = esc(s.text);
  else html = renderRationaleView(s.text, state.visibleRationale);
  const el = $('snippet-text');
  el.innerHTML = html;
  el.classList.toggle('selecting', !!state.mode);
  const banner = $('mode-banner');
  banner.hidden = !state.mode;
  banner.textContent =
    state.mode === 'correct' ? 'Drag over the text that should have been highlighted'
    : state.mode === 'missed' ? `Highlight evidence for "${state.missedTheme}"` : '';
  $('selection-bar').hidden = !state.mode;
  $('selection-preview').textContent = state.pendingSelection ?? '(nothing selected yet)';
  $('btn-selection-submit').disabled = !state.pendingSelection;
}

function renderHumanThemes() {
  const mine = new Set(humanThemes());
  $('human-themes').innerHTML = state.db.codebook.themes
    .map((t) => `<label class="chip ${mine.has(t.name) ? 'on' : ''}" title="${esc(t.definition)}">
      <input type="checkbox" data-theme="${esc(t.name)}" ${mine.has(t.name) ? 'checked' : ''}/> ${esc(t.name)}</label>`)
    .join('');
  const accepted = state.db.accepted_themes[state.snippetId] ?? [];
  $('accepted-themes-wrap').hidden = accepted.length === 0;
  $('accepted-themes').innerHTML = accepted.map((t) => `<span class="chip ai">${esc(t)}</span>`).join('');
}

function renderRecommendations() {
  const sid = state.snippetId;
  const loading = state.loading.has(sid);
  const r = run();
  const btn = $('btn-recommend');
  btn.disabled = loading;
  btn.textContent = loading ? 'Working…' : r ? 'Regenerate' : 'Get AI recommendations';
  $('rec-status').innerHTML = loading
    ? '<span class="spinner"></span> Encoding snippet, extracting rationales, assigning themes… (this can take up to a minute)'
    : state.error[sid] ? `<span class="error">Failed: ${esc(state.error[sid])}</span>`
    : r && r.recommendations.length === 0 ? 'The AI found no theme evidence in this snippet.'
    : r ? 'Select a recommendation to review it.' : '';

  const decisions = state.db.decisions[sid] ?? {};
  $('rec-list').innerHTML = r && !loading ? r.recommendations.map((rec) => {
    const selected = rec.id === state.recId;
    const decision = decisions[rec.id];
    return `<div class="rec ${selected ? 'selected' : ''} ${decision ?? ''}" data-rec="${esc(rec.id)}">
      <div class="row between">
        <strong>${esc(rec.theme)}</strong>
        ${decision ? `<span class="decision ${decision}">${decision === 'accept' ? 'Accepted' : 'Rejected'}</span>` : ''}
      </div>
      <div class="conf"><div class="conf-bar" style="width:${Math.round(rec.confidence * 100)}%"></div>
        <span>${Math.round(rec.confidence * 100)}% confidence</span></div>
      ${selected ? renderSelectedRec(rec, decision) : `<div class="muted small">${rec.rationales.length} rationale${rec.rationales.length === 1 ? '' : 's'}</div>`}
    </div>`;
  }).join('') : '';

  const details = $('model-details');
  details.hidden = !r || loading;
  if (r && !loading) {
    $('embedding-view').innerHTML = '<h4>Embedding (model 1)</h4>' + state.db.embedding_dimensions
      .map((d, i) => `<div class="emb-row"><span>${esc(d)}</span><div class="emb-bar"><div style="width:${Math.round((r.embeddings[i] ?? 0) * 100)}%"></div></div><span class="num">${(r.embeddings[i] ?? 0).toFixed(2)}</span></div>`)
      .join('');
    $('prediction-table').innerHTML = '<tr><th>Rationale (model 2 extract)</th><th>Theme (model 2 assign)</th><th>Confidence</th></tr>' +
      r.rationales.map((x, i) => `<tr><td>${esc(x)}</td><td>${esc(r.theme_predictions[i] ?? '—')}</td><td class="num">${(r.confidence_scores[i] ?? 0).toFixed(2)}</td></tr>`).join('');
  }
}

function renderSelectedRec(rec, decision) {
  const sid = state.snippetId;
  const rationales = rec.rationales.map((x) =>
    `<button class="rationale-chip ${x === state.visibleRationale ? 'on' : ''}" data-rationale="${esc(x)}">“${esc(x)}”</button>`).join('');
  const correct = state.visibleRationale && state.mode !== 'correct'
    ? '<button class="ghost small" data-action="correct">Correct this highlight</button>' : '';
  const questions = decision ? state.db.questions[sid]?.[rec.id] ?? [] : [];
  const answers = state.db.answers[sid]?.[rec.id] ?? [];
  return `
    <div class="rec-body">
      <div class="small muted">Why the AI suggests this — click to highlight in the snippet:</div>
      <div class="rationales">${rationales}</div>
      ${correct}
      <div class="row decide">
        <button class="accept ${decision === 'accept' ? 'on' : ''}" data-action="accept">Accept</button>
        <button class="reject ${decision === 'reject' ? 'on' : ''}" data-action="reject">Reject</button>
      </div>
      ${questions.length ? `<div class="questions"><div class="small muted">A few quick questions about this recommendation:</div>
        ${questions.map((q, i) => `<div class="question"><span>${esc(q)}</span>
          <span class="yn"><button data-q="${i}" data-a="yes" class="${answers[i] === 'yes' ? 'on' : ''}">Yes</button><button data-q="${i}" data-a="no" class="${answers[i] === 'no' ? 'on' : ''}">No</button></span></div>`).join('')}
      </div>` : ''}
    </div>`;
}

function renderMissed() {
  const r = run();
  const card = $('missed-card');
  if (!r || state.loading.has(state.snippetId)) { card.hidden = true; return; }
  const recThemes = new Set(r.recommendations.map((x) => x.theme));
  const missed = humanThemes().filter((t) => !recThemes.has(t));
  card.hidden = missed.length === 0;
  const reported = new Set(state.db.feedback.filter((f) => f.type === 'missed_theme_feedback' && f.snippet_id === state.snippetId).map((f) => f.missed_theme));
  $('missed-themes').innerHTML = missed
    .map((t) => `<button class="chip ${t === state.missedTheme ? 'on' : ''}" data-missed="${esc(t)}">${esc(t)}${reported.has(t) ? ' ✓' : ''}</button>`)
    .join('');
}

// ---------- events ----------
function bind() {
  $('snippet-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) selectSnippet(li.dataset.id);
  });
  $('codebook-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-code]');
    if (b) selectCode(b.dataset.code).catch((err) => toast(err.message));
  });
  $('human-themes').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-theme]');
    if (cb) toggleHumanTheme(cb.dataset.theme, cb.checked).catch((err) => toast(err.message));
  });
  $('btn-recommend').addEventListener('click', requestRecommendations);
  $('rec-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-rec]');
    if (!card) return;
    const rationale = e.target.closest('[data-rationale]');
    const action = e.target.closest('[data-action]')?.dataset.action;
    const q = e.target.closest('[data-q]');
    if (card.dataset.rec !== state.recId) return selectRecommendation(card.dataset.rec);
    if (rationale) return selectRationale(rationale.dataset.rationale);
    if (action === 'correct') return startCorrection();
    if (action === 'accept' || action === 'reject') return decide(action).catch((err) => toast(err.message));
    if (q) return answer(Number(q.dataset.q), q.dataset.a).catch((err) => toast(err.message));
  });
  $('missed-themes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-missed]');
    if (b) startMissed(b.dataset.missed);
  });
  $('snippet-text').addEventListener('mouseup', onSnippetMouseUp);
  $('btn-selection-submit').addEventListener('click', () => submitSelection().catch((err) => toast(err.message)));
  $('btn-selection-cancel').addEventListener('click', cancelSelection);

  $('btn-import').addEventListener('click', () => {
    $('import-text').value = JSON.stringify({ snippets: state.db.snippets, codebook: state.db.codebook }, null, 2);
    $('dlg-import').showModal();
  });
  $('dlg-import').addEventListener('close', async () => {
    const v = $('dlg-import').returnValue;
    try {
      if (v === 'import') await api('/api/import', JSON.parse($('import-text').value));
      else if (v === 'reset') await api('/api/reset', {});
      else return;
      await reload();
      selectSnippet(null);
      toast('Data replaced.');
    } catch (err) { toast(`Import failed: ${err.message}`); }
  });
  $('btn-feedback-log').addEventListener('click', () => {
    $('feedback-json').textContent = JSON.stringify(state.db.feedback, null, 2) || '[]';
    $('dlg-feedback').showModal();
  });
  $('btn-export').addEventListener('click', () => {
    const { human_themes, decisions, accepted_themes, questions, answers, feedback } = state.db;
    const blob = new Blob([JSON.stringify({ human_themes, decisions, accepted_themes, questions, answers, feedback }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'system-x-feedback.json' });
    a.click();
  });
}

async function reload() {
  state.db = await api('/api/state');
}

await reload();
bind();
render();
