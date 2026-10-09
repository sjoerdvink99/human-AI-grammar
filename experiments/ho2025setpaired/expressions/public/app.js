// System X front end. Views map onto the design's processes:
//   Setup    → process 1 (human_1 select book, human_1 specify settings, then the model steps)
//   Edit     → processes 2, 3, 4 (edit a part, regenerate parts, change concepts)
//   Delegate → processes 5, 6 (choose mode, modify delegation)
//   Read     → processes 7, 8 (robot presents / parent reads, child navigates)

import { robotFace, speak, stopSpeaking } from './robot.js';
import { buildSequence, selectItem } from './shared/session.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const state = {
  lib: null,
  tab: 'setup',
  bookId: null,                       // book_1
  settings: { frameworkId: 'dialogic-peer', childAge: 5, domain: 'science', maxConcepts: 2, density: 'half' }, // settings_1
  promptInstructions: '',             // prompt_instructions_1
  project: null,
  projects: [],
  selectedParts: new Set(),           // content_parts_1
  editing: null,                      // content_part_1
  conceptDraft: null,                 // concepts_2 (before applying)
  busy: null,
  compare: false,
  session: null,
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg, isError) {
  const t = $('#toast'); t.textContent = msg; t.className = isError ? 'error' : ''; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), isError ? 7000 : 3000);
}
async function busy(label, fn) {
  state.busy = label; render();
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { state.busy = null; render(); }
}

const book = () => state.lib.books.find((b) => b.id === (state.project?.bookId || state.bookId));
const framework = () => state.lib.frameworks.find((f) => f.id === (state.project?.settings.frameworkId || state.settings.frameworkId));
const concept = (id) => state.lib.conceptSet.find((c) => c.id === id);
const typeLabel = (t) => state.lib.frameworks.flatMap((f) => f.componentTypes).find((x) => x.type === t)?.label || t;

// ---------------------------------------------------------------- render
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === state.tab);
    const need = { edit: !!state.project?.learningContents?.length, delegate: !!state.project?.learningContents?.length, read: !!state.project?.delegation };
    b.disabled = b.dataset.tab !== 'setup' && !need[b.dataset.tab];
  });
  const views = { setup: renderSetup, edit: renderEdit, delegate: renderDelegate, read: renderRead };
  $('#view').innerHTML = (state.busy ? `<div class="busy"><div class="spinner"></div>${esc(state.busy)}</div>` : '') + views[state.tab]();
  if (state.tab === 'edit' && state.editing) $('#edit-text')?.focus();
}

function renderSetup() {
  const L = state.lib, s = state.settings;
  const seg = (name, values, cur, labels = {}) => `<div class="seg">${values.map((v) => `<button data-action="set" data-k="${name}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${esc(labels[v] ?? v)}</button>`).join('')}</div>`;
  return `
  <section class="panel">
    <h2>Choose a picture book</h2>
    <div class="gallery">${L.books.map((b) => `
      <button class="bookcard ${state.bookId === b.id ? 'on' : ''}" data-action="pick-book" data-id="${b.id}">
        <div class="cover">${b.cover}</div><strong>${esc(b.title)}</strong><small>${b.pages.length} pages</small>
      </button>`).join('')}</div>
    ${state.bookId ? `<details class="preview"><summary>Preview pages</summary><div class="pagestrip">${book().pages.map((p) => `<figure>${p.illustration}<figcaption>${p.page}. ${esc(p.text)}</figcaption></figure>`).join('')}</div></details>` : ''}
  </section>
  <section class="panel">
    <h2>Settings</h2>
    <div class="form">
      <label>Learning framework</label>
      <div class="frameworks">${L.frameworks.map((f) => `
        <button class="fw ${s.frameworkId === f.id ? 'on' : ''}" data-action="set" data-k="frameworkId" data-v="${f.id}">
          <strong>${esc(f.name)}</strong><span>${esc(f.description)}</span>
          <em>${f.componentTypes.map((t) => esc(t.label)).join(' → ')}</em></button>`).join('')}</div>
      <label>Child's age</label>${seg('childAge', [3, 4, 5, 6, 7, 8], s.childAge)}
      <label>Focus</label>${seg('domain', L.domains, s.domain)}
      <label>Concepts (max)</label>${seg('maxConcepts', [1, 2, 3, 4], s.maxConcepts)}
      <label>How often</label>${seg('density', Object.keys(L.densities), s.density, L.densities)}
    </div>
    <details class="advanced"><summary>Prompt instructions (advanced)</summary>
      <textarea id="prompt-instructions" rows="7">${esc(state.promptInstructions)}</textarea>
      <button class="link" data-action="reset-instructions">Reset to default</button>
    </details>
    <div class="actions"><button class="primary" data-action="create" ${state.bookId && !state.busy ? '' : 'disabled'}>Create learning contents ✨</button></div>
  </section>
  ${state.projects.length ? `<section class="panel"><h2>Earlier sessions</h2><ul class="projects">${state.projects.map((p) => `
    <li><button class="link" data-action="open-project" data-id="${p.id}">${esc(L.books.find((b) => b.id === p.bookId)?.title)} · ${new Date(p.createdAt).toLocaleString()}</button>
    <small>${(p.concepts || []).map((c) => esc(concept(c)?.label)).join(', ')}</small></li>`).join('')}</ul></section>` : ''}`;
}

function renderEdit() {
  const p = state.project, b = book();
  const draft = state.conceptDraft || new Set(p.concepts);
  const draftChanged = [...draft].sort().join() !== [...p.concepts].sort().join();
  const prev = state.compare ? p.history[p.history.length - 1] : null;
  const prevText = (id) => prev?.learningContents.flatMap((l) => l.components).find((c) => c.id === id)?.text;
  const changed = new Set(p.lastChanged || []);
  const byDomain = state.lib.domains.map((d) => [d, state.lib.conceptSet.filter((c) => c.domain === d)]);
  return `
  <section class="panel concepts">
    <div class="row"><h2>Concepts</h2>
      <span class="ver">version ${p.version} · ${esc(p.lastReason || '')}</span>
      ${p.history.length ? `<button class="ghost" data-action="undo">↶ Undo</button><label class="chk"><input type="checkbox" data-action="compare" ${state.compare ? 'checked' : ''}/> compare with previous</label>` : ''}
    </div>
    <p class="hint">Click concepts to change what the book teaches, then apply.</p>
    ${byDomain.map(([d, cs]) => `<div class="chips"><span class="dom">${esc(d)}</span>${cs.map((c) => `<button class="chip ${draft.has(c.id) ? 'on' : ''}" data-action="toggle-concept" data-id="${c.id}">${esc(c.label)}</button>`).join('')}</div>`).join('')}
    ${draftChanged ? `<div class="actions"><button class="ghost" data-action="reset-concepts">Cancel</button><button class="primary" data-action="apply-concepts" ${draft.size ? '' : 'disabled'}>Apply concept change</button></div>` : ''}
  </section>
  <div class="toolbar">
    <span>${state.selectedParts.size} part(s) selected</span>
    <button class="primary" data-action="regenerate" ${state.selectedParts.size && !state.busy ? '' : 'disabled'}>↻ Regenerate selected</button>
    ${state.selectedParts.size ? '<button class="ghost" data-action="clear-selection">Clear</button>' : ''}
    <span class="spacer"></span>
    <button class="primary" data-action="go" data-tab="delegate">Next: who says what →</button>
  </div>
  ${b.pages.map((pg) => {
    const lc = p.learningContents.find((l) => l.page === pg.page);
    return `<section class="pagerow">
      <figure class="page">${pg.illustration}<figcaption><b>${pg.page}</b> ${esc(pg.text)}</figcaption></figure>
      <div class="lc">${lc ? `
        <div class="lchead"><span class="tag">${esc(concept(lc.concept)?.label || lc.concept)}</span></div>
        ${lc.components.map((c) => `
          <div class="part ${state.selectedParts.has(c.id) ? 'sel' : ''} ${changed.has(c.id) ? 'changed' : ''}">
            <input type="checkbox" title="select for regeneration" data-action="select-part" data-id="${c.id}" ${state.selectedParts.has(c.id) ? 'checked' : ''}/>
            <div class="body">
              <span class="type">${esc(typeLabel(c.type))}</span>
              ${state.editing === c.id ? `
                <textarea id="edit-text" rows="3">${esc(c.text)}</textarea>
                <div class="actions small"><button class="ghost" data-action="cancel-edit">Cancel</button><button class="primary" data-action="save-edit" data-id="${c.id}">Save</button></div>`
              : `<p class="text" data-action="start-edit" data-id="${c.id}" title="click to edit">${esc(c.text)}</p>`}
              ${c.expected_answer ? `<small class="answer">Expected: ${esc(c.expected_answer)}</small>` : ''}
              ${prev && prevText(c.id) !== undefined && prevText(c.id) !== c.text ? `<small class="before">Before: ${esc(prevText(c.id))}</small>` : ''}
            </div>
          </div>`).join('')}` : '<p class="empty">No learning content on this page — just reading.</p>'}
      </div></section>`;
  }).join('')}`;
}

function renderDelegate() {
  const p = state.project, d = p.delegation;
  const seq = buildSequence(book(), p.learningContents);
  const modes = { robot: ['🤖', 'Robot-led', 'The robot reads the pages and does every learning part. You can sit back and enjoy.'],
    parent: ['🧑', 'Parent-led', 'You read and talk; the robot stays quiet and shows the parts to you as cue cards.'],
    together: ['🤝', 'Together', 'You and the robot take turns reading pages and share the learning parts.'] };
  return `
  <section class="panel"><h2>Who leads the reading?</h2>
    <div class="modes">${Object.entries(modes).map(([m, [icon, name, desc]]) => `
      <button class="mode ${d?.mode === m ? 'on' : ''}" data-action="mode" data-mode="${m}"><span class="icon">${icon}</span><strong>${name}</strong><span>${desc}</span></button>`).join('')}</div>
  </section>
  ${d ? `<section class="panel"><div class="row"><h2>Who says what</h2><span class="hint">Click to switch any part between robot and you.</span></div>
    <table class="deleg"><tbody>${seq.map((it) => `
      <tr class="${it.kind}"><td class="pg">${it.page}</td><td class="ty">${it.kind === 'page' ? 'Page text' : esc(typeLabel(it.type))}</td><td>${esc(it.text)}</td>
      <td class="who"><div class="seg">${['robot', 'parent'].map((a) => `<button data-action="assign" data-id="${it.id}" data-actor="${a}" class="${d.assignments[it.id] === a ? 'on ' + a : ''}">${a === 'robot' ? '🤖 Robot' : '🧑 Me'}</button>`).join('')}</div>
      ${d.overrides?.[it.id] ? '<small>changed</small>' : ''}</td></tr>`).join('')}</tbody></table>
    <div class="actions"><button class="primary" data-action="go" data-tab="read">Start reading ▶</button></div></section>` : ''}`;
}

function renderRead() {
  const s = state.session;
  if (!s) return '<section class="panel"><p>Preparing…</p></section>';
  const b = book();
  if (s.done) return `<section class="panel center"><div class="robotbox">${robotFace('excited')}</div><h2>The end! 🎉</h2>
    <div class="actions"><button class="primary" data-action="nav" data-nav="back">◀ Back</button><button class="ghost" data-action="restart">Read again</button></div></section>`;
  const it = s.item, pg = b.pages.find((x) => x.page === it.page);
  const pct = Math.round((s.index / s.sequence.length) * 100);
  return `
  <div class="reader">
    <figure class="bigpage">${pg.illustration}<figcaption>${esc(pg.text)}</figcaption></figure>
    <div class="side">
      <div class="robotbox ${it.actor === 'parent' ? 'listening' : ''}">${robotFace(s.expression, s.talking)}</div>
      ${it.actor === 'robot'
        ? `<div class="bubble robot-say">${s.loading ? '<span class="dots">…</span>' : esc(it.kind === 'page' ? '📖 ' + it.text : it.text)}</div>`
        : `<div class="cue"><div class="cuehead">🧑 Your turn — say this aloud</div><p>${esc(it.text)}</p>
            ${s.answer ? `<small>Expected answer: ${esc(s.answer)}</small>` : ''}
            <button class="primary" data-action="nav" data-nav="next">I said it ✓</button></div>`}
    </div>
  </div>
  <div class="progress"><div style="width:${pct}%"></div></div>
  <div class="kidnav">
    <button data-action="nav" data-nav="back" ${s.index === 0 ? 'disabled' : ''}>◀<span>Back</span></button>
    <button data-action="nav" data-nav="repeat">↻<span>Again</span></button>
    <button data-action="nav" data-nav="next" class="go">▶<span>Next</span></button>
  </div>`;
}

// ---------------------------------------------------------------- reading session (processes 7 & 8)
const exprCache = new Map();   // item id + text → robot_expression_1
const speechCache = new Map(); // text + expression → robot_speech_1 url

async function robotExpression(item) {
  if (item.kind === 'page') return 'happy';
  const key = item.id + '|' + item.text;
  if (!exprCache.has(key)) exprCache.set(key, api('/api/robot/expression', { component: { type: item.type, text: item.text } }).then((r) => r.expression).catch(() => 'neutral'));
  return exprCache.get(key);
}
async function robotSpeech(text, expression) {
  const key = expression + '|' + text;
  if (!speechCache.has(key)) speechCache.set(key, api('/api/robot/speech', { text, expression }).catch(() => ({ url: null })));
  return speechCache.get(key);
}
function prefetch(from) {
  const s = state.session;
  const nextRobot = s.sequence.slice(from + 1).find((x) => s.delegation.assignments[x.id] === 'robot');
  if (nextRobot) robotExpression(nextRobot).then((e) => robotSpeech(nextRobot.text, e));
}

function startSession() {
  stopSpeaking();
  const p = state.project;
  const sequence = buildSequence(book(), p.learningContents);
  state.session = { sequence, delegation: p.delegation, index: 0, expression: 'neutral', talking: false };
  navigate(undefined);
}

async function navigate(navigation) {
  const s = state.session;
  stopSpeaking();
  const { index, item, done } = selectItem(s.sequence, s.delegation, s.index, navigation); // tool_1 select
  const token = (s.token = Symbol());
  Object.assign(s, { index, item, done, talking: false, answer: null });
  if (done) { s.expression = 'excited'; return render(); }
  const comp = p().learningContents.flatMap((l) => l.components).find((c) => c.id === item.id);
  s.answer = comp?.expected_answer || null;
  if (item.actor === 'parent') { // process 8: current_parent_component_1 → parent speaks (human_1 translate)
    s.expression = 'happy'; s.loading = false; render(); prefetch(index); return;
  }
  // process 7: model select expression → tool_2 translate → tool_3 execute
  s.loading = true; s.expression = 'thinking'; render();
  const expression = await robotExpression(item);
  const speech = await robotSpeech(item.text, expression);
  if (s.token !== token) return;
  s.loading = false; s.expression = expression; render();
  prefetch(index);
  await speak({ url: speech.url, text: item.text, expression,
    onStart: () => { if (s.token === token) { s.talking = true; render(); } },
    onEnd: () => { if (s.token === token) { s.talking = false; render(); } } });
}
const p = () => state.project;

// ---------------------------------------------------------------- actions
const actions = {
  'pick-book': (el) => { state.bookId = el.dataset.id; },
  set: (el) => { const k = el.dataset.k; state.settings[k] = ['childAge', 'maxConcepts'].includes(k) ? Number(el.dataset.v) : el.dataset.v; },
  'reset-instructions': () => { state.promptInstructions = state.lib.promptInstructions; },
  create: () => busy('Choosing concepts for this book…', async () => {
    let proj = await api('/api/projects', { bookId: state.bookId, settings: state.settings, promptInstructions: state.promptInstructions });
    state.project = proj;
    toast(`Concepts: ${proj.concepts.map((c) => concept(c).label).join(', ')}`);
    state.busy = `Writing learning contents for ${proj.concepts.map((c) => concept(c).label).join(', ')}…`; render();
    state.project = await api(`/api/projects/${proj.id}/generate`, {});
    resetEditState(); state.tab = 'edit'; loadProjects();
  }),
  'open-project': (el) => busy('Opening…', async () => {
    state.project = await api(`/api/projects/${el.dataset.id}`);
    state.bookId = state.project.bookId; resetEditState();
    if (!state.project.learningContents.length) { state.busy = 'Writing learning contents…'; render(); state.project = await api(`/api/projects/${state.project.id}/generate`, {}); }
    state.tab = 'edit';
  }),
  // process 2
  'start-edit': (el) => { state.editing = el.dataset.id; },
  'cancel-edit': () => { state.editing = null; },
  'save-edit': (el) => busy('Saving…', async () => {
    state.project = await api(`/api/projects/${p().id}/edit`, { componentId: el.dataset.id, text: $('#edit-text').value });
    state.editing = null;
  }),
  // process 3
  'select-part': (el) => { const id = el.dataset.id; state.selectedParts.has(id) ? state.selectedParts.delete(id) : state.selectedParts.add(id); },
  'clear-selection': () => state.selectedParts.clear(),
  regenerate: () => busy(`Regenerating ${state.selectedParts.size} part(s)…`, async () => {
    state.project = await api(`/api/projects/${p().id}/regenerate`, { componentIds: [...state.selectedParts] });
    state.selectedParts.clear(); state.compare = true;
  }),
  // process 4
  'toggle-concept': (el) => { const d = state.conceptDraft || (state.conceptDraft = new Set(p().concepts)); d.has(el.dataset.id) ? d.delete(el.dataset.id) : d.add(el.dataset.id); },
  'reset-concepts': () => { state.conceptDraft = null; },
  'apply-concepts': () => busy('Revising learning contents for the new concepts…', async () => {
    state.project = await api(`/api/projects/${p().id}/concepts`, { conceptIds: [...state.conceptDraft] });
    state.conceptDraft = null; state.selectedParts.clear(); state.compare = true;
  }),
  undo: () => busy('Undoing…', async () => { state.project = await api(`/api/projects/${p().id}/undo`, {}); state.conceptDraft = null; }),
  compare: () => { state.compare = !state.compare; },
  // process 5 & 6
  mode: (el) => busy('Assigning…', async () => { state.project = await api(`/api/projects/${p().id}/mode`, { mode: el.dataset.mode }); }),
  assign: (el) => busy('Updating…', async () => { state.project = await api(`/api/projects/${p().id}/delegation`, { itemId: el.dataset.id, actor: el.dataset.actor }); }),
  go: (el) => switchTab(el.dataset.tab),
  // process 7 & 8
  nav: (el) => { navigate(el.dataset.nav); return 'no-render'; },
  restart: () => { startSession(); return 'no-render'; },
};

function resetEditState() { state.selectedParts.clear(); state.editing = null; state.conceptDraft = null; state.compare = false; }
function switchTab(tab) {
  if (tab !== 'read') { stopSpeaking(); state.session = null; }
  state.tab = tab;
  if (tab === 'read') { render(); startSession(); }
}

document.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('#tabs button');
  if (tabBtn && !tabBtn.disabled) { switchTab(tabBtn.dataset.tab); render(); return; }
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled || state.busy && el.tagName === 'BUTTON' && el.dataset.action !== 'nav') return;
  if (el.dataset.action === 'compare' || el.dataset.action === 'select-part') e.stopPropagation();
  const fn = actions[el.dataset.action];
  if (!fn) return;
  const r = fn(el);
  if (r === 'no-render') return;
  if (r instanceof Promise) await r; else render();
});
document.addEventListener('input', (e) => { if (e.target.id === 'prompt-instructions') state.promptInstructions = e.target.value; });

async function loadProjects() { state.projects = await api('/api/projects').catch(() => []); }

(async function init() {
  state.lib = await api('/api/library');
  state.promptInstructions = state.lib.promptInstructions;
  await loadProjects();
  render();
})();
