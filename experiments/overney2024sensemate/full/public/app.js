// System X frontend. Names follow the design's identifiers (snippet, codebook, human_themes, …).
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  codebook: [],
  snippets: [],
  assignments: {},
  decisions: {},
  snippetId: null,        // snippet_1
  code: null,             // code_1 (P2)
  codeDetails: {},        // code_definition_1 + code_example_1 by id
  ai: {},                 // per snippet: { open, loading, error, data }
  recIndex: 0,            // recommendation_1 (tab)
  showReason: false,      // visible_rationale_1 shown (P6)
  showInternals: false,
  editor: null,           // { mode: 'correct' | 'missed', themeId, selected: Set<number> } (P7 / P9)
  questions: {},          // `${snippetId}:${themeId}` -> { items, answers, submitted } (P8)
  toast: '',
};

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

// ---------- derived state ----------
const snippet = () => state.snippets.find((s) => s.id === state.snippetId);
const coding = (id = state.snippetId) => state.assignments[id] ?? { human: [], accepted: [] };
const themeName = (id) => state.codebook.find((t) => t.id === id)?.name ?? id;
const aiState = () => state.ai[state.snippetId] ?? { open: false };
const recommendations = () => aiState().data?.recommendations ?? [];
const recommendation = () => recommendations()[state.recIndex];
const decisionFor = (themeId) => state.decisions[state.snippetId]?.[themeId];
const assignedThemes = (id) => {
  const c = coding(id);
  return [...new Set([...c.human, ...c.accepted])];
};

function flash(msg) {
  state.toast = msg;
  render();
  setTimeout(() => { if (state.toast === msg) { state.toast = ''; render(); } }, 2500);
}

// ---------- actions ----------
// P1 [human select]
function selectSnippet(id) {
  Object.assign(state, { snippetId: id, recIndex: 0, showReason: false, editor: null });
  render();
}

// P1 [human assign]
async function toggleTheme(themeId, checked) {
  state.assignments[state.snippetId] = await api('/api/assign', { snippetId: state.snippetId, themeId, checked });
  render();
}

// P2 [human select] -> [tool extract]
async function selectCode(themeId) {
  state.code = state.code === themeId ? null : themeId;
  if (state.code && !state.codeDetails[themeId]) {
    render();
    state.codeDetails[themeId] = await api(`/api/code?id=${encodeURIComponent(themeId)}`);
  }
  render();
}

// P3 (triggered when the user expands the hidden suggestions) + P4 [human select]
async function openSuggestions(regenerate = false) {
  const id = state.snippetId;
  const ai = (state.ai[id] = { ...aiState(), open: true, loading: true, error: null });
  state.recIndex = 0;
  state.showReason = false;
  state.editor = null;
  render();
  try {
    ai.data = await api(`/api/recommendations?snippetId=${id}${regenerate ? '&regenerate=1' : ''}`);
  } catch (e) {
    ai.error = e.message;
  }
  ai.loading = false;
  render();
}

function selectRecommendation(i) {
  Object.assign(state, { recIndex: i, showReason: false, editor: null });
  render();
}

// P4 [human evaluate] -> P5 [tool assign] (approve) / P8 [tool compose] (reject)
async function decide(decision) {
  const rec = recommendation();
  const out = await api('/api/decision', { snippetId: state.snippetId, themeId: rec.themeId, decision });
  state.assignments[state.snippetId] = out.coding;
  state.decisions[state.snippetId] = out.decisions;
  if (decision === 'reject') {
    state.questions[`${state.snippetId}:${rec.themeId}`] = { items: out.questions, answers: [], submitted: false };
  }
  if (decision === 'approve') flash(`"${rec.name}" assigned to this story`);
  else render();
}

// P8 [human evaluate]
function answer(k, value) {
  const q = state.questions[`${state.snippetId}:${recommendation().themeId}`];
  q.answers[k] = q.answers[k] === value ? undefined : value;
  render();
}
async function submitAnswers() {
  const rec = recommendation();
  const q = state.questions[`${state.snippetId}:${rec.themeId}`];
  await api('/api/feedback/answers', { snippetId: state.snippetId, themeId: rec.themeId, answers: q.answers });
  q.submitted = true;
  flash('Thanks — your answers were recorded');
}

// P6 [human select] -> [tool translate]
function toggleReason() {
  state.showReason = !state.showReason;
  if (!state.showReason && state.editor?.mode === 'correct') state.editor = null;
  render();
}

// P7 [human modify] / P9 [human select] — highlighting interface
function openEditor(mode, themeId, initial = []) {
  state.editor = { mode, themeId, selected: new Set(initial) };
  render();
  $('#story').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function toggleWord(wi) {
  const sel = state.editor.selected;
  sel.has(wi) ? sel.delete(wi) : sel.add(wi);
  render();
}
async function submitEditor() {
  const { mode, themeId, selected } = state.editor;
  const indices = [...selected].sort((a, b) => a - b);
  if (mode === 'correct') {
    await api('/api/feedback/rationale', { snippetId: state.snippetId, themeId, corrected: indices }); // P7 tool compose
    flash('Corrected highlighting submitted as feedback');
  } else {
    if (!indices.length) return flash('Select at least one word');
    await api('/api/feedback/missed', { snippetId: state.snippetId, themeId, indices }); // P9 tool compose
    flash(`Evidence for "${themeName(themeId)}" recorded`);
  }
  state.editor = null;
  render();
}

// ---------- rendering ----------
function render() {
  renderProgress();
  renderStories();
  renderStory();
  renderAI();
  renderCodebook();
}

function renderProgress() {
  const coded = state.snippets.filter((s) => assignedThemes(s.id).length).length;
  $('#progress').innerHTML = `${coded} / ${state.snippets.length} stories coded` + (state.toast ? `<span class="toast">${esc(state.toast)}</span>` : '');
}

function renderStories() {
  $('#stories').innerHTML = '<h2>Stories</h2>' + state.snippets.map((s) => {
    const n = assignedThemes(s.id).length;
    return `<button class="story-item ${s.id === state.snippetId ? 'active' : ''}" data-story="${s.id}">
      <span class="title">${esc(s.title)}</span>
      <span class="meta">${esc(s.speaker)}</span>
      <span class="badge ${n ? 'done' : ''}">${n ? `${n} theme${n > 1 ? 's' : ''}` : 'uncoded'}</span>
    </button>`;
  }).join('');
}

function renderStory() {
  const s = snippet();
  if (!s) { $('#story').innerHTML = '<p class="empty">Select a story on the left to start coding.</p>'; return; }
  const ed = state.editor;
  const rec = recommendation();
  // visible_rationale_1 -> rationale_view_1: bold words
  const bold = new Set(state.showReason && rec ? rec.rationale : []);
  const text = s.pieces.map((p) => {
    if (p.wi === undefined) return esc(p.t);
    if (ed) return `<span class="word editable ${ed.selected.has(p.wi) ? 'picked' : ''}" data-wi="${p.wi}">${esc(p.t)}</span>`;
    return bold.has(p.wi) ? `<b class="rationale">${esc(p.t)}</b>` : esc(p.t);
  }).join('');

  let banner = '';
  if (ed) {
    const what = ed.mode === 'correct'
      ? `Correct the AI's reason for <b>${esc(themeName(ed.themeId))}</b>: click words to select or deselect them.`
      : `Which words show <b>${esc(themeName(ed.themeId))}</b>? Click words to select them.`;
    banner = `<div class="editor-banner">${what}
      <div class="row"><span>${ed.selected.size} word(s) selected</span>
      <button class="primary" data-act="submit-editor">Submit feedback</button>
      <button data-act="cancel-editor">Cancel</button></div></div>`;
  } else if (state.showReason && rec) {
    banner = `<div class="reason-banner">Bold words are the evidence the AI used for <b>${esc(rec.name)}</b>.</div>`;
  }
  $('#story').innerHTML = `<header><h2>${esc(s.title)}</h2><span class="meta">${esc(s.speaker)}</span></header>
    ${banner}<p class="snippet ${ed ? 'editing' : ''}">${text}</p>`;
}

function renderAI() {
  const s = snippet();
  const el = $('#ai');
  if (!s) { el.innerHTML = ''; return; }
  const ai = aiState();
  if (!ai.open) {
    el.innerHTML = `<div class="ai-closed"><button data-act="open-ai">Show AI suggestions</button>
      <span class="hint">Optional. You can code the story yourself without them.</span></div>`;
    return;
  }
  let body;
  if (ai.loading) body = '<div class="loading"><span class="spinner"></span>Generating suggestions — embedding words, extracting rationales, classifying themes… (this can take a minute)</div>';
  else if (ai.error) body = `<div class="error">Could not generate suggestions: ${esc(ai.error)} <button data-act="regen">Try again</button></div>`;
  else if (!recommendations().length) body = '<p class="empty">The AI has no theme suggestions for this story.</p>';
  else body = renderTabs() + renderRecommendation();

  el.innerHTML = `<div class="ai-head"><h2>AI suggestions</h2>
      ${ai.loading ? '' : '<button class="link" data-act="regen">Regenerate</button>'}
      <button class="link" data-act="close-ai">Hide</button></div>
    ${body}
    ${ai.data && !ai.loading ? renderInternals(ai.data) : ''}`;
}

function renderTabs() {
  return `<div class="tabs" role="tablist">${recommendations().map((r, i) => {
    const d = decisionFor(r.themeId);
    return `<button role="tab" class="tab ${i === state.recIndex ? 'active' : ''}" data-rec="${i}">
      ${esc(r.name)} <span class="conf">${Math.round(r.confidence * 100)}%</span>${d ? `<span class="dec ${d}">${d}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

function renderRecommendation() {
  const rec = recommendation();
  if (!rec) return '';
  const d = decisionFor(rec.themeId);
  const q = state.questions[`${state.snippetId}:${rec.themeId}`];
  const btn = (val, label) => `<button class="decision ${val} ${d === val ? 'chosen' : ''}" data-decide="${val}">${label}</button>`;
  let questions = '';
  if (d === 'reject' && q && q.items.length) {
    questions = q.submitted
      ? '<p class="done">Thanks — your answers were recorded.</p>'
      : `<div class="questions"><h3>Help us understand (optional)</h3>
        ${q.items.map((it, k) => `<div class="question"><span>${esc(it.question)}</span>
          <span class="yn"><button class="${q.answers[k] === 'yes' ? 'chosen' : ''}" data-answer="${k}:yes">Yes</button>
          <button class="${q.answers[k] === 'no' ? 'chosen' : ''}" data-answer="${k}:no">No</button></span></div>`).join('')}
        <button class="primary" data-act="submit-answers">Submit answers</button></div>`;
  }
  return `<div class="rec">
    <div class="rec-head"><h3>${esc(rec.name)}</h3>
      <div class="confbar" title="classification confidence"><div style="width:${Math.round(rec.confidence * 100)}%"></div></div>
      <span class="conf">${Math.round(rec.confidence * 100)}% confident</span></div>
    <p class="question-line">Does this theme apply to the story?</p>
    <div class="decisions">${btn('approve', 'Approve')}${btn('reject', 'Reject')}${btn('unsure', 'Unsure')}</div>
    <div class="reason-actions">
      <button data-act="reason">${state.showReason ? 'Hide reason' : 'View reason'}</button>
      ${state.showReason ? '<button data-act="correct">Correct highlighting</button>' : ''}
    </div>
    ${questions}
  </div>`;
}

// numeric representations shown as heat cells and bars (embeddings_1, confidence_scores_1)
function renderInternals(data) {
  if (!state.showInternals) return '<button class="link internals-toggle" data-act="internals">Show model details</button>';
  const words = snippet().words;
  const cell = (v) => {
    const a = Math.min(1, Math.abs(v));
    const color = v >= 0 ? `rgba(37,99,235,${a})` : `rgba(220,38,38,${a})`;
    return `<td style="background:${color}" title="${v.toFixed(2)}"></td>`;
  };
  const emb = `<table class="emb"><thead><tr><th></th>${data.embeddings.dims.map((d) => `<th>${d}</th>`).join('')}</tr></thead>
    <tbody>${data.embeddings.vectors.map((v, i) => `<tr><th>${esc(words[i])}</th>${v.map(cell).join('')}</tr>`).join('')}</tbody></table>`;
  const preds = data.theme_predictions.map((p) => {
    const c = data.confidence_scores.find((x) => x.themeId === p.themeId).confidence;
    const r = data.rationales.find((x) => x.themeId === p.themeId).indices.map((i) => words[i]).join(' ');
    return `<tr><td>${esc(themeName(p.themeId))}</td><td>${p.applies ? 'applies' : '—'}</td>
      <td><div class="confbar small"><div style="width:${Math.round(c * 100)}%"></div></div></td><td class="r">${esc(r)}</td></tr>`;
  }).join('');
  return `<details open class="internals"><summary data-act="internals">Model details</summary>
    <h4>Theme predictions (model_2)</h4><table class="preds"><tr><th>Theme</th><th>Prediction</th><th>Confidence</th><th>Rationale words</th></tr>${preds}</table>
    <h4>Word embeddings (model_1)</h4><div class="emb-wrap">${emb}</div></details>`;
}

function renderCodebook() {
  const s = snippet();
  const c = coding();
  const recIds = new Set(recommendations().map((r) => r.themeId));
  const recsLoaded = Boolean(aiState().data) && !aiState().loading;
  $('#codebook').innerHTML = '<h2>Codebook</h2>' + (s ? '' : '<p class="hint">Select a story to assign themes.</p>') +
    state.codebook.map((t) => {
      const human = c.human.includes(t.id);
      const accepted = c.accepted.includes(t.id);
      const detail = state.code === t.id
        ? (state.codeDetails[t.id]
          ? `<div class="code-detail"><p><b>Definition.</b> ${esc(state.codeDetails[t.id].code_definition)}</p><p><b>Example.</b> <i>“${esc(state.codeDetails[t.id].code_example)}”</i></p></div>`
          : '<div class="code-detail">Loading…</div>')
        : '';
      // P9: a human theme the AI did not recommend
      const missed = s && human && recsLoaded && !recIds.has(t.id)
        ? `<button class="link evidence" data-missed="${t.id}" title="The AI did not suggest this theme. Show which words support it.">Add evidence</button>` : '';
      return `<div class="theme">
        <label><input type="checkbox" data-theme="${t.id}" ${human || accepted ? 'checked' : ''} ${s ? '' : 'disabled'} /></label>
        <button class="theme-name ${state.code === t.id ? 'open' : ''}" data-code="${t.id}">${esc(t.name)}</button>
        ${accepted ? '<span class="ai-badge" title="Approved AI suggestion">AI</span>' : ''}${missed}
        ${detail}</div>`;
    }).join('');
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-story],[data-code],[data-rec],[data-decide],[data-answer],[data-act],[data-missed],.word.editable');
  if (!t) return;
  const run = (p) => Promise.resolve(p).catch((err) => flash(err.message));
  if (t.dataset.story) return selectSnippet(t.dataset.story);
  if (t.dataset.code) return run(selectCode(t.dataset.code));
  if (t.dataset.rec) return selectRecommendation(Number(t.dataset.rec));
  if (t.dataset.decide) return run(decide(t.dataset.decide));
  if (t.dataset.answer) { const [k, v] = t.dataset.answer.split(':'); return answer(Number(k), v); }
  if (t.dataset.missed) return openEditor('missed', t.dataset.missed);
  if (t.dataset.wi !== undefined) return toggleWord(Number(t.dataset.wi));
  switch (t.dataset.act) {
    case 'open-ai': return run(openSuggestions(false));
    case 'regen': return run(openSuggestions(true));
    case 'close-ai': state.ai[state.snippetId].open = false; state.showReason = false; state.editor = null; return render();
    case 'reason': return toggleReason();
    case 'correct': return openEditor('correct', recommendation().themeId, recommendation().rationale);
    case 'submit-editor': return run(submitEditor());
    case 'cancel-editor': state.editor = null; return render();
    case 'submit-answers': return run(submitAnswers());
    case 'internals': e.preventDefault(); state.showInternals = !state.showInternals; return render();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.theme) toggleTheme(e.target.dataset.theme, e.target.checked).catch((err) => flash(err.message));
});

// ---------- boot ----------
const init = await api('/api/init');
Object.assign(state, init);
state.snippetId = state.snippets[0]?.id ?? null;
render();
