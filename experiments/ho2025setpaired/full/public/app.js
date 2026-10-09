import { api } from './api.js';
import { COMPONENTS, COMPONENT_LABELS, MODES, assignByMode, reassign, isCustomized } from './delegation.js';
import { currentComponent, navigate, buildSequence } from './session.js';
import { robotFaceSvg, speak, stopSpeaking } from './robot.js';

const STORE = 'systemx-project-v1';
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- application state (named after the design's representations) ----------
const state = {
  library: null,          // books_1* (+ frameworks_1* concept lists for menus)
  tab: 'create',
  bookId: null,           // book_1
  settings: { grade: 'K', subject: 'Science' }, // settings_1
  contentBookId: null,    // book_1 that the generated contents belong to
  contentSettings: null,  // the settings the current learning contents were generated with
  concepts: [],           // concepts_n*
  learningContents: [],   // learning_contents_n*
  versions: [],           // earlier learning_contents per page (for revert)
  mode: null,             // mode_1
  delegation: null,       // delegation_n
  ui: { page: 0, editing: null, busy: {}, error: null, generating: false, notice: null },
  session: { cursor: 0, started: false, status: 'idle', expression: 'calm', speaking: false, token: 0, finished: false },
};

function save() {
  const { bookId, contentBookId, settings, contentSettings, concepts, learningContents, versions, mode, delegation } = state;
  localStorage.setItem(STORE, JSON.stringify({ bookId, contentBookId, settings, contentSettings, concepts, learningContents, versions, mode, delegation }));
}
function restore() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(STORE)) || {}); } catch { /* ignore */ }
  if (state.learningContents.length) state.tab = 'edit';
}

const book = () => state.library?.books.find((b) => b.id === state.contentBookId); // book_1 the contents belong to
const frameworkConcepts = (st = state.settings) => state.library?.frameworks.find((f) => f.grade === st.grade && f.subject === st.subject)?.concepts ?? [];
const conceptById = (id) => { for (const f of state.library.frameworks) { const c = f.concepts.find((x) => x.id === id); if (c) return c; } return null; };
const hasContent = () => state.learningContents.length > 0 && book();

function setError(e) { state.ui.error = e ? (e.message || String(e)) : null; render(); }
function notice(msg) { state.ui.notice = msg; render(); setTimeout(() => { if (state.ui.notice === msg) { state.ui.notice = null; render(); } }, 3000); }

// ---------- Process 1: Generate learning content ----------
async function generate() {
  if (!state.bookId) return;
  if (hasContent() && !confirm(`This replaces your current activities for “${book().title}”. Continue?`)) return;
  state.ui.generating = true; state.ui.error = null; render();
  try {
    const { concepts, learningContents } = await api.generate({ bookId: state.bookId, ...state.settings });
    Object.assign(state, { contentSettings: { ...state.settings }, contentBookId: state.bookId, concepts, learningContents, versions: learningContents.map(() => []), mode: null, delegation: null });
    state.ui.page = 0; state.tab = 'edit';
    resetSession();
    save();
  } catch (e) { state.ui.error = `Generation failed: ${e.message}`; }
  state.ui.generating = false; render();
}

// ---------- shared update of learning_contents_n → learning_contents_n+1 ----------
function replacePageContent(page, next) {
  state.versions[page] = [...(state.versions[page] || []), state.learningContents[page]];
  state.learningContents = state.learningContents.map((c, i) => (i === page ? next : c));
  state.concepts = state.concepts.map((c) => (c.page === page ? { ...c, conceptId: next.conceptId } : c));
  save();
}
function revertPage(page) {
  const prev = state.versions[page]?.at(-1);
  if (!prev) return;
  state.versions[page] = state.versions[page].slice(0, -1);
  state.learningContents = state.learningContents.map((c, i) => (i === page ? prev : c));
  state.concepts = state.concepts.map((c) => (c.page === page ? { ...c, conceptId: prev.conceptId } : c));
  save(); render();
}

// ---------- Process 2: Manually edit (select content_part → modify) ----------
function startEdit(page, field, index = null) { state.ui.editing = { page, field, index }; render(); document.querySelector('.edit-box textarea')?.focus(); }
function saveEdit(value) {
  const { page, field, index } = state.ui.editing;
  const v = value.trim();
  if (!v) return setError('Text cannot be empty.');
  const cur = state.learningContents[page];
  const next = { ...cur };
  if (field === 'choices') { next.choices = cur.choices.map((c, i) => (i === index ? v : c)); }
  else next[field] = v;
  state.ui.editing = null; state.ui.error = null;
  replacePageContent(page, next); render();
}
function setCorrect(page, index) {
  const cur = state.learningContents[page];
  if (cur.answerIndex === index) return;
  replacePageContent(page, { ...cur, answerIndex: index }); render();
}

// ---------- Process 3: Regenerate (select content_parts → compose → model modify~) ----------
async function regenerate(page, components) {
  const key = `regen-${page}`;
  state.ui.busy[key] = components === 'all' ? ['quiz', 'explanation', 'motivation'] : components;
  state.ui.error = null; render();
  try {
    const cur = state.learningContents[page];
    const { learningContent } = await api.regenerate({ bookId: state.contentBookId, page, components, conceptId: cur.conceptId, current: cur });
    replacePageContent(page, learningContent);
    notice(`Page ${page + 1}: new ${components === 'all' ? 'activity' : components.join(' & ')} ready. Review it, or use “Revert”.`);
  } catch (e) { state.ui.error = `Regeneration failed: ${e.message}`; }
  delete state.ui.busy[key]; render();
}

// ---------- Process 4: Change educational concept (select → compose → model modify~) ----------
async function changeConceptFor(page, conceptId) {
  const before = state.concepts.find((c) => c.page === page)?.conceptId;
  if (conceptId === before) return;
  state.concepts = state.concepts.map((c) => (c.page === page ? { ...c, conceptId, reason: 'Chosen by you' } : c)); // concepts_2
  const key = `concept-${page}`;
  state.ui.busy[key] = true; state.ui.error = null; render();
  try {
    const { learningContent } = await api.concept({ bookId: state.contentBookId, page, conceptId, previous: state.learningContents[page] });
    replacePageContent(page, learningContent);
    notice(`Page ${page + 1}: new activity for “${conceptById(conceptId)?.name}”.`);
  } catch (e) {
    state.concepts = state.concepts.map((c) => (c.page === page ? { ...c, conceptId: before } : c));
    state.ui.error = `Could not create content for the new concept: ${e.message}`;
  }
  delete state.ui.busy[key]; save(); render();
}

// ---------- Process 5: Configure collaboration (specify mode → assign) ----------
function chooseMode(mode) {
  if (state.delegation && isCustomized(state.delegation) && !confirm('Choosing a mode resets your individual assignments. Continue?')) return;
  state.mode = mode;
  state.delegation = assignByMode(mode, book().pages.length);
  save(); render();
  if (state.tab === 'read' && state.session.started) enterComponent();
}

// ---------- Process 6: Adjust individual responsibilities (modify delegation) ----------
function setOwner(page, component, owner) {
  state.delegation = reassign(state.delegation, page, component, owner);
  save(); render();
  const cur = state.session.started && currentComponent(book(), state.learningContents, state.delegation, state.session.cursor);
  if (state.tab === 'read' && cur && (page === 'all' || cur.page === page) && cur.component === component) enterComponent();
}

// ---------- Processes 7 & 8: reading session ----------
function resetSession() {
  stopSpeaking();
  state.session = { cursor: 0, started: false, status: 'idle', expression: 'calm', speaking: false, token: state.session.token + 1, finished: false };
}

async function enterComponent() {
  const s = state.session;
  const token = ++s.token;
  stopSpeaking();
  s.speaking = false;
  const cur = currentComponent(book(), state.learningContents, state.delegation, s.cursor); // [tool_1 select]
  if (!cur) { s.finished = true; s.status = 'done'; s.expression = 'happy'; render(); speak('The end! Great reading today.'); return; }
  if (cur.owner === 'parent') { // Process 8: robot stays silent, parent delivers
    s.status = 'parent'; s.expression = 'calm'; render(); return;
  }
  // Process 7: model select expression → tool_2 speech → tool_3 robot presents
  s.status = 'thinking'; render();
  let expression = 'calm';
  try { expression = (await api.expression({ component: cur.component, text: cur.text })).expression; }
  catch (e) { console.warn('expression failed, using calm', e); }
  if (token !== s.token) return;
  s.expression = expression; s.speaking = true; s.status = 'speaking'; render();
  prefetchNextExpression(cur.cursor);
  await speak(cur.text);
  if (token !== s.token) return;
  s.speaking = false; s.status = 'waiting'; render();
}

function prefetchNextExpression(cursor) {
  for (let c = cursor + 1; c < cursor + 4; c++) {
    const n = currentComponent(book(), state.learningContents, state.delegation, c);
    if (n?.owner === 'robot') { api.expression({ component: n.component, text: n.text }).catch(() => {}); return; }
  }
}

function navigation(nav) { // human_2 specify navigation_1 → loop back to tool_1 select
  state.session.cursor = navigate(state.session.cursor, nav);
  enterComponent();
}
function parentDone() { state.session.cursor = navigate(state.session.cursor, 'next'); enterComponent(); }
function startReading() { resetSession(); state.session.started = true; enterComponent(); }
function jumpTo(cursor) { state.session.cursor = cursor; state.session.finished = false; if (state.session.started) enterComponent(); else render(); }

// ---------- rendering ----------
function render() {
  const tabs = [['create', '1 · Create'], ['edit', '2 · Review & edit'], ['read', '3 · Read together']];
  $app.innerHTML = `
    <header class="topbar">
      <div class="brand">📚🤖 <b>Story Buddy</b> <span class="muted">parent & robot reading activities</span></div>
      <nav>${tabs.map(([id, label]) => `<button class="tab ${state.tab === id ? 'active' : ''}" data-tab="${id}" ${id !== 'create' && !hasContent() ? 'disabled' : ''}>${label}</button>`).join('')}</nav>
    </header>
    ${state.ui.error ? `<div class="banner error">${esc(state.ui.error)} <button data-act="dismiss">×</button></div>` : ''}
    ${state.ui.notice ? `<div class="banner ok">${esc(state.ui.notice)}</div>` : ''}
    <main>${state.tab === 'create' ? renderCreate() : state.tab === 'edit' ? renderEdit() : renderRead()}</main>`;
}

function renderCreate() {
  const { books, frameworks } = state.library;
  const grades = [...new Set(frameworks.map((f) => f.grade))];
  const subjects = [...new Set(frameworks.map((f) => f.subject))];
  return `
  <section class="create">
    <h2>Choose a storybook</h2>
    <div class="book-grid">
      ${books.map((b) => `<button class="book-card ${b.id === state.bookId ? 'selected' : ''}" data-act="book" data-id="${b.id}">
        <img src="${b.cover}" alt=""><div class="title">${esc(b.title)}</div><div class="muted">${b.pages.length} pages</div></button>`).join('')}
    </div>
    <h2>Who is reading?</h2>
    <div class="settings">
      <label>Grade level <select data-act="grade">${grades.map((g) => `<option ${g === state.settings.grade ? 'selected' : ''} value="${g}">${g === 'K' ? 'Kindergarten' : `Grade ${g}`}</option>`).join('')}</select></label>
      <label>Subject <select data-act="subject">${subjects.map((s) => `<option ${s === state.settings.subject ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    </div>
    <p class="muted">Concepts available: ${frameworkConcepts().map((c) => esc(c.name)).join(' · ')}</p>
    <button class="primary big" data-act="generate" ${!state.bookId || state.ui.generating ? 'disabled' : ''}>
      ${state.ui.generating ? '<span class="spinner"></span> Choosing concepts and writing activities… (about a minute)' : '✨ Generate learning activities'}
    </button>
  </section>`;
}

function editable(page, field, value, index = null, cls = '') {
  const e = state.ui.editing;
  if (e && e.page === page && e.field === field && e.index === index)
    return `<div class="edit-box"><textarea rows="${field === 'explanation' ? 4 : 2}">${esc(value)}</textarea>
      <div class="row"><button class="primary small" data-act="save-edit">Save</button><button class="small" data-act="cancel-edit">Cancel</button></div></div>`;
  return `<span class="editable ${cls}" data-act="edit" data-page="${page}" data-field="${field}" ${index !== null ? `data-index="${index}"` : ''} title="Click to edit">${esc(value)}</span>`;
}

function renderEdit() {
  const b = book(); const p = state.ui.page; const lc = state.learningContents[p];
  const conceptId = state.concepts.find((c) => c.page === p)?.conceptId;
  const concept = conceptById(conceptId);
  const reason = state.concepts.find((c) => c.page === p)?.reason;
  const regenBusy = state.ui.busy[`regen-${p}`] || [];
  const conceptBusy = !!state.ui.busy[`concept-${p}`];
  const busy = (c) => conceptBusy || regenBusy.includes(c);
  const regenBtn = (c) => `<button class="icon" data-act="regen" data-comp="${c}" title="Regenerate ${c}" ${busy(c) ? 'disabled' : ''}>↻</button>`;
  return `
  <section class="edit-layout">
    <aside class="pages">
      ${b.pages.map((pg, i) => `<button class="page-thumb ${i === p ? 'active' : ''}" data-act="page" data-page="${i}">
        <img src="${pg.image}" alt=""><span>Page ${i + 1}</span><small>${esc(conceptById(state.concepts[i]?.conceptId)?.name ?? '')}</small>
        ${state.ui.busy[`regen-${i}`] || state.ui.busy[`concept-${i}`] ? '<span class="spinner tiny"></span>' : ''}</button>`).join('')}
    </aside>
    <div class="page-editor">
      <div class="page-view"><img src="${b.pages[p].image}" alt="page ${p + 1} illustration"><p class="story-text">${esc(b.pages[p].text)}</p></div>
      <div class="concept-row">
        <label>Educational concept
          <select data-act="concept" ${conceptBusy ? 'disabled' : ''}>
            ${frameworkConcepts(state.contentSettings || state.settings).map((c) => `<option value="${c.id}" ${c.id === conceptId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select></label>
        ${conceptBusy ? '<span class="spinner"></span> writing new content for this concept…' : `<span class="muted" title="${esc(concept?.description)}">${esc(reason || concept?.description || '')}</span>`}
      </div>
      <div class="row page-actions">
        <button data-act="regen" data-comp="all" ${regenBusy.length || conceptBusy ? 'disabled' : ''}>↻ Regenerate whole page</button>
        <button data-act="revert" ${state.versions[p]?.length ? '' : 'disabled'}>↶ Revert (${state.versions[p]?.length || 0} earlier)</button>
      </div>
      <div class="card ${busy('quiz') ? 'loading' : ''}"><div class="card-h"><b>Quiz question</b>${regenBtn('quiz')}</div>
        <p class="q">${editable(p, 'question', lc.question)}</p>
        <ol class="choices">${lc.choices.map((c, i) => `<li class="${i === lc.answerIndex ? 'correct' : ''}">
          <input type="radio" name="correct" title="Mark as correct answer" data-act="correct" data-index="${i}" ${i === lc.answerIndex ? 'checked' : ''}>
          ${editable(p, 'choices', c, i)} ${i === lc.answerIndex ? '<span class="tag">correct</span>' : ''}</li>`).join('')}</ol></div>
      <div class="card ${busy('explanation') ? 'loading' : ''}"><div class="card-h"><b>Explanation</b>${regenBtn('explanation')}</div><p>${editable(p, 'explanation', lc.explanation)}</p></div>
      <div class="card ${busy('motivation') ? 'loading' : ''}"><div class="card-h"><b>Motivation</b>${regenBtn('motivation')}</div><p>${editable(p, 'motivation', lc.motivation)}</p></div>
      <p class="muted small">Click any text to edit it. Use ↻ to ask for a new version of one part or the whole page.</p>
    </div>
    <aside class="collab">${renderCollab(p)}
      <button class="primary big" data-act="to-read" ${state.delegation ? '' : 'disabled'}>Start reading →</button>
    </aside>
  </section>`;
}

function renderModes() {
  return `<div class="modes">${Object.entries(MODES).map(([id, m]) => `<button class="mode ${state.mode === id ? 'active' : ''}" data-act="mode" data-mode="${id}">
    <b>${m.label}</b><small>${m.blurb}</small></button>`).join('')}</div>`;
}

function ownerToggle(page, component, owner) {
  return `<button class="owner o-${owner}" data-act="owner" data-page="${page}" data-comp="${component}" data-owner="${owner === 'robot' ? 'parent' : 'robot'}" title="Click to switch">
    ${owner === 'robot' ? '🤖 Robot' : '🧑 Parent'}</button>`;
}

function renderCollab(highlightPage) {
  const d = state.delegation;
  return `<h3>Parent–robot collaboration</h3>${renderModes()}
    ${d ? `<h4>Who does what ${isCustomized(d) ? '<span class="tag">customized</span>' : ''}</h4>
    <table class="deleg"><thead><tr><th></th>${COMPONENTS.map((c) => `<th>${COMPONENT_LABELS[c]}</th>`).join('')}</tr>
      <tr class="all-row"><td>All pages</td>${COMPONENTS.map((c) => `<td><button class="tiny-btn" data-act="owner" data-page="all" data-comp="${c}" data-owner="parent">🧑</button><button class="tiny-btn" data-act="owner" data-page="all" data-comp="${c}" data-owner="robot">🤖</button></td>`).join('')}</tr></thead>
      <tbody>${d.pages.map((row, i) => `<tr class="${i === highlightPage ? 'hl' : ''}"><td>p${i + 1}</td>${COMPONENTS.map((c) => `<td>${ownerToggle(i, c, row[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p class="muted">Pick a mode to assign the reading, quiz, explanation and motivation to you or the robot.</p>'}`;
}

function renderRead() {
  const b = book();
  if (!state.delegation) return `<section class="center-card"><h2>Choose how you and the robot share the reading</h2>${renderModes()}</section>`;
  const s = state.session;
  const cur = s.finished ? null : currentComponent(b, state.learningContents, state.delegation, s.cursor);
  const page = cur ? cur.page : Math.min(b.pages.length - 1, Math.floor(s.cursor / COMPONENTS.length));
  const lc = state.learningContents[page];
  const seq = buildSequence(b.pages.length);
  const robotTurn = cur?.owner === 'robot';
  const statusText = { idle: 'Press start when you are ready.', thinking: 'Getting ready…', speaking: 'Speaking…', waiting: 'Press a button: repeat or next.', parent: 'Your turn, parent! I will listen quietly.', done: 'All done!' }[s.status];
  return `
  <section class="read-layout">
    <div class="book-stage">
      <div class="page-view big"><img src="${b.pages[page].image}" alt="page ${page + 1}">
        <p class="story-text ${cur?.component === 'reading' ? 'active' : ''}">${esc(b.pages[page].text)}</p></div>
      ${cur && ['quiz', 'explanation'].includes(cur.component) ? `<div class="quiz-board"><b>${esc(lc.question)}</b><div class="choice-row">${lc.choices.map((c, i) => `<span class="choice ${cur.component === 'explanation' && i === lc.answerIndex ? 'correct' : ''}">${'ABC'[i]}. ${esc(c)}</span>`).join('')}</div></div>` : ''}
      <div class="timeline">${seq.map((x, i) => `<button class="step ${i === s.cursor && !s.finished ? 'now' : ''} ${i < s.cursor ? 'past' : ''} o-${state.delegation.pages[x.page][x.component]}" data-act="jump" data-cursor="${i}" title="Page ${x.page + 1} · ${COMPONENT_LABELS[x.component]} (${state.delegation.pages[x.page][x.component]})">${x.component === 'reading' ? x.page + 1 : ''}</button>`).join('')}</div>
      <div class="row">
        ${s.started ? '<button data-act="restart">⟲ Restart</button>' : '<button class="primary big" data-act="start">▶ Start reading</button>'}
        <button data-act="to-edit">← Back to editor</button>
      </div>
    </div>
    <div class="side">
      <div class="robot ${robotTurn ? 'turn' : ''}">
        ${robotFaceSvg(s.expression, s.speaking)}
        <div class="bubble">${robotTurn && (s.status === 'speaking' || s.status === 'waiting') ? esc(cur.text) : `<span class="muted">${esc(statusText)}</span>`}</div>
        <div class="robot-meta"><span class="tag">${esc(s.expression)}</span> ${robotTurn ? esc(statusText) : ''}</div>
        <div class="robot-buttons">
          <button class="child-btn repeat" data-act="nav" data-nav="repeat" ${robotTurn && s.status === 'waiting' ? '' : 'disabled'}>🔁<span>Repeat</span></button>
          <button class="child-btn next" data-act="nav" data-nav="next" ${robotTurn && s.status !== 'thinking' ? '' : 'disabled'}>▶<span>Next</span></button>
        </div>
      </div>
      ${cur && cur.owner === 'parent' ? `<div class="parent-card">
        <h3>🧑 Your turn: ${COMPONENT_LABELS[cur.component]}</h3>
        <p class="script">${esc(cur.text)}</p>
        ${cur.component === 'quiz' ? `<p class="muted">Correct answer: <b>${esc(lc.choices[lc.answerIndex])}</b></p>` : ''}
        ${cur.component === 'reading' ? '' : `<p class="muted small">Tip: ${esc(conceptById(lc.conceptId)?.name)}: ${esc(conceptById(lc.conceptId)?.description)}</p>`}
        <button class="primary" data-act="parent-done">Done, next →</button></div>` : ''}
      ${cur ? `<div class="card"><h4>Page ${cur.page + 1}: who does what</h4>
        <div class="owner-row">${COMPONENTS.map((c) => `<div class="${cur.component === c ? 'now' : ''}"><small>${COMPONENT_LABELS[c]}</small>${ownerToggle(cur.page, c, state.delegation.pages[cur.page][c])}</div>`).join('')}</div>
        <p class="muted small">Mode: ${esc(MODES[state.mode]?.label)}${isCustomized(state.delegation) ? ' (customized)' : ''}. You can switch roles any time.</p></div>` : ''}
    </div>
  </section>`;
}

// ---------- events ----------
$app.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-tab],[data-act]');
  if (!t || t.disabled) return;
  if (t.dataset.tab) { if (state.tab === 'read' && t.dataset.tab !== 'read') resetSession(); state.tab = t.dataset.tab; state.ui.editing = null; return render(); }
  const d = t.dataset; const p = state.ui.page;
  switch (d.act) {
    case 'dismiss': return setError(null);
    case 'book': state.bookId = d.id; save(); return render();
    case 'generate': return generate();
    case 'page': state.ui.page = Number(d.page); state.ui.editing = null; return render();
    case 'edit': return startEdit(Number(d.page), d.field, d.index !== undefined ? Number(d.index) : null);
    case 'save-edit': return saveEdit(document.querySelector('.edit-box textarea').value);
    case 'cancel-edit': state.ui.editing = null; return render();
    case 'correct': return setCorrect(p, Number(d.index));
    case 'regen': return regenerate(p, d.comp === 'all' ? 'all' : [d.comp]);
    case 'revert': return revertPage(p);
    case 'mode': return chooseMode(d.mode);
    case 'owner': return setOwner(d.page === 'all' ? 'all' : Number(d.page), d.comp, d.owner);
    case 'to-read': state.tab = 'read'; resetSession(); return render();
    case 'to-edit': resetSession(); state.tab = 'edit'; return render();
    case 'start': return startReading();
    case 'restart': return startReading();
    case 'nav': return navigation(d.nav);
    case 'parent-done': return parentDone();
    case 'jump': return jumpTo(Number(d.cursor));
  }
});
$app.addEventListener('change', (ev) => {
  const d = ev.target.dataset;
  if (d.act === 'grade') { state.settings.grade = ev.target.value; save(); render(); }
  if (d.act === 'subject') { state.settings.subject = ev.target.value; save(); render(); }
  if (d.act === 'concept') changeConceptFor(state.ui.page, ev.target.value);
});
$app.addEventListener('keydown', (ev) => {
  if (ev.target.matches('.edit-box textarea')) {
    if (ev.key === 'Escape') { state.ui.editing = null; render(); }
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) saveEdit(ev.target.value);
  }
});

// ---------- boot ----------
(async () => {
  restore();
  state.library = await api.library();
  if (state.contentBookId && !book()) Object.assign(state, { contentBookId: null, learningContents: [], concepts: [], tab: 'create' });
  render();
})();
