// Story Studio front end. Names follow the design's identifiers.
const $ = (id) => document.getElementById(id);
const storyEl = $('story');

// ---- story: artifact language, with versions (story_1 -> story_2 …) ----
const state = {
  history: [], // story versions
  index: -1,
  cursor: 0, // cursor_1: selection spatial
  span: null, // {start, end}: replacement/elaboration/rewrite span
  request: null, // last request for Regenerate
  pending: 0,
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem('story-studio') || 'null');
    if (saved?.history?.length) { state.history = saved.history; state.index = saved.index; }
  } catch { /* ignore */ }
  if (!state.history.length) { state.history = ['']; state.index = 0; }
  storyEl.value = state.history[state.index];
}
function saveState() {
  localStorage.setItem('story-studio', JSON.stringify({ history: state.history.slice(-100), index: Math.min(state.index, 99) }));
}
function story() { return storyEl.value; }

/** Commit a new story version (story_n -> story_n+1). */
function commitVersion(text) {
  if (text === state.history[state.index]) return;
  state.history = state.history.slice(0, state.index + 1);
  state.history.push(text);
  if (state.history.length > 100) state.history.shift();
  state.index = state.history.length - 1;
  storyEl.value = text;
  saveState();
  renderVersion();
}
let typingTimer;
storyEl.addEventListener('input', () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => commitVersion(storyEl.value), 1200);
  updateSelection();
});
$('undo').onclick = () => {
  commitVersion(storyEl.value);
  if (state.index > 0) { state.index--; storyEl.value = state.history[state.index]; saveState(); renderVersion(); }
};
$('redo').onclick = () => {
  if (state.index < state.history.length - 1) { state.index++; storyEl.value = state.history[state.index]; saveState(); renderVersion(); }
};
$('new-story').onclick = () => {
  if (story().trim() && !confirm('Start a new, empty story? The current one stays available through Undo.')) return;
  commitVersion('');
  $('start-box').open = true;
  hideResults();
};
function renderVersion() {
  $('version').textContent = `version ${state.index + 1} of ${state.history.length}`;
  $('undo').disabled = state.index <= 0;
  $('redo').disabled = state.index >= state.history.length - 1;
  updateSelection();
}

// ---- human select: cursor_1 / *_span_1 on the story itself ----
function updateSelection() {
  const { selectionStart: s, selectionEnd: e } = storyEl;
  state.cursor = e;
  state.span = e > s && story().slice(s, e).trim() ? { start: s, end: e } : null;
  const words = state.span ? story().slice(s, e).trim().split(/\s+/).length : 0;
  $('sel-hint').textContent = state.span ? `(${words} word${words === 1 ? '' : 's'} selected)` : '(select a passage in the story)';
  $('status').textContent = state.span
    ? `Selection: characters ${s}–${e}`
    : `Cursor at character ${state.cursor} of ${story().length}`;
  document.querySelectorAll('[data-needs="span"]').forEach((b) => (b.disabled = !state.span || state.pending > 0));
  document.querySelectorAll('[data-needs="cursor"]').forEach((b) => (b.disabled = state.pending > 0));
}
['select', 'keyup', 'mouseup', 'focus'].forEach((ev) => storyEl.addEventListener(ev, updateSelection));
document.addEventListener('selectionchange', () => { if (document.activeElement === storyEl) updateSelection(); });

// ---- API ----
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---- Results panel (generative output: loading, validation errors, regeneration, review) ----
const OPS = {
  continue: { title: 'Continuations', path: '/api/continue', key: 'continuations', prompt: 'continuation_prompt', mode: 'insert' },
  replace: { title: 'Alternatives', path: '/api/replace', key: 'alternatives', prompt: 'replacement_prompt', mode: 'replace' },
  elaborate: { title: 'Elaborations', path: '/api/elaborate', key: 'elaborations', prompt: 'elaboration_prompt', mode: 'replace' },
  rewrite: { title: 'Rewrites', path: '/api/rewrite', key: 'rewrites', prompt: 'rewrite_prompt', mode: 'replace' },
  custom: { title: 'Answer', path: '/api/custom', key: 'custom_output', prompt: 'custom_prompt', mode: 'insert' },
  followup: { title: 'Answer', path: '/api/followup', key: 'followup_output', prompt: 'followup_prompt', mode: 'insert' },
};

function hideResults() { $('results').hidden = true; }

function setPending(delta) {
  state.pending += delta;
  document.querySelectorAll('aside button').forEach((b) => { if (!b.dataset.needs) b.disabled = state.pending > 0; });
  updateSelection();
}

async function runOp(opName, extra = {}) {
  const op = OPS[opName];
  const text = story();
  commitVersion(text);
  const body = { story: text, ...extra };
  if (op.mode === 'insert') body.cursor = state.cursor;
  if (op.mode === 'replace') body.span = { ...state.span };
  const req = { opName, body, target: op.mode === 'replace' ? text.slice(body.span.start, body.span.end) : null };
  state.request = req;
  await execute(req);
}

async function execute(req) {
  const op = OPS[req.opName];
  $('results').hidden = false;
  $('results-title').textContent = op.title + (req.body.custom_request ? ` — “${req.body.custom_request}”` : '') +
    (req.body.suggested_request ? ` — “${req.body.suggested_request}”` : '') +
    (req.body.style_request ? ` — ${req.body.style_request}` : '');
  $('results-target').textContent = req.target ? `For: “${truncate(req.target, 160)}”` : `Insert at character ${req.body.cursor}`;
  $('results-body').innerHTML = '<div class="loading"><span class="spinner"></span>Writing… (this can take a little while)</div>';
  $('results-prompt').textContent = '';
  setPending(1);
  try {
    const data = await api(op.path, req.body);
    if (state.request !== req) return; // superseded
    $('results-prompt').textContent = data[op.prompt] || '';
    const items = Array.isArray(data[op.key]) ? data[op.key] : [data[op.key]];
    renderCandidates(req, items);
  } catch (e) {
    if (state.request === req) $('results-body').innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  } finally {
    setPending(-1);
  }
}
$('btn-regenerate').onclick = () => state.request && execute(state.request);

// human select (pick a candidate) -> human modify (edit then apply) -> story_2
function renderCandidates(req, items) {
  const body = $('results-body');
  body.innerHTML = '';
  items.forEach((text) => {
    const card = document.createElement('button');
    card.className = 'card';
    card.textContent = text;
    card.onclick = () => openEditor(req, text, card);
    body.appendChild(card);
  });
}

function openEditor(req, text, card) {
  document.querySelectorAll('.card.chosen').forEach((c) => c.classList.remove('chosen'));
  document.querySelectorAll('.apply-box').forEach((b) => b.remove());
  card.classList.add('chosen');
  const box = document.createElement('div');
  box.className = 'apply-box';
  box.innerHTML = `<label>Edit before applying</label><textarea rows="5"></textarea>
    <div class="row"><button class="primary">${req.target ? 'Replace selection' : 'Insert at cursor'}</button><button class="ghost">Cancel</button></div>`;
  const ta = box.querySelector('textarea');
  ta.value = text;
  box.querySelector('.primary').onclick = () => applyCandidate(req, ta.value);
  box.querySelector('.ghost').onclick = () => { box.remove(); card.classList.remove('chosen'); };
  card.after(box);
  ta.focus();
}

function applyCandidate(req, text) {
  const current = story();
  let start, end, notice = '';
  if (req.target != null) {
    ({ start, end } = req.body.span);
    if (current.slice(start, end) !== req.target) {
      const found = current.indexOf(req.target);
      if (found < 0) { alert('The selected passage has changed since the request. Select it again and retry.'); return; }
      start = found; end = found + req.target.length; notice = ' (passage had moved)';
    }
  } else {
    start = end = Math.min(req.body.cursor, current.length);
    if (current.slice(0, start) !== req.body.story.slice(0, req.body.cursor)) {
      start = end = current.length; notice = ' (story changed; appended at end)';
    }
    text = joinAtCursor(current, start, text);
  }
  const next = current.slice(0, start) + text + current.slice(end);
  commitVersion(next);
  storyEl.focus();
  storyEl.setSelectionRange(start, start + text.length);
  updateSelection();
  $('status').textContent = `Applied${notice}. Version ${state.index + 1} saved — Undo to revert.`;
  hideResults();
}

function joinAtCursor(storyText, pos, text) {
  const before = storyText[pos - 1];
  const after = storyText[pos];
  let t = text;
  if (before && !/\s/.test(before) && !/^[\s.,;:!?)'"”’—-]/.test(t)) t = ' ' + t;
  if (after && !/\s/.test(after) && !/[\s—-]$/.test(t)) t = t + ' ';
  return t;
}

// ---- Process 1: writing_prompt -> opening -> story ----
$('btn-opening').onclick = async () => {
  const writing_prompt = $('writing-prompt').value.trim();
  if (!writing_prompt) { $('writing-prompt').focus(); return; }
  if (story().trim() && !confirm('Replace the current story with a new opening? The current version stays available through Undo.')) return;
  const btn = $('btn-opening');
  btn.textContent = 'Writing opening…';
  setPending(1);
  try {
    const { opening } = await api('/api/opening', { writing_prompt });
    commitVersion(story());
    commitVersion(opening);
    storyEl.focus();
    storyEl.setSelectionRange(opening.length, opening.length);
    $('start-box').open = false;
    hideResults();
  } catch (e) {
    alert(e.message);
  } finally {
    btn.textContent = 'Write opening';
    setPending(-1);
  }
};

// ---- Processes 2, 3, 5, 6, 7 ----
$('btn-continue').onclick = () => runOp('continue');
$('btn-replace').onclick = () => state.span && runOp('replace');
$('btn-elaborate').onclick = () => state.span && runOp('elaborate');
$('btn-rewrite').onclick = () => {
  const style_request = $('style-request').value.trim();
  if (!style_request) { $('style-request').focus(); $('style-request').placeholder = 'Describe the rewrite first…'; return; }
  if (state.span) runOp('rewrite', { style_request });
};
$('btn-custom').onclick = () => {
  const custom_request = $('custom-request').value.trim();
  if (!custom_request) { $('custom-request').focus(); return; }
  runOp('custom', { custom_request });
};
$('custom-request').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-custom').click(); });
$('style-request').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-rewrite').click(); });
// Keep selection info captured before buttons steal focus.
document.querySelectorAll('aside button').forEach((b) => b.addEventListener('mousedown', () => {
  if (document.activeElement === storyEl) updateSelection();
}));

// ---- Process 8: meta_prompt -> suggested_requests* -> suggested_request -> followup_output ----
$('btn-suggest').onclick = async () => {
  const chips = $('suggestions');
  chips.innerHTML = '<div class="loading"><span class="spinner"></span>Thinking of requests…</div>';
  setPending(1);
  try {
    const { suggested_requests } = await api('/api/suggest', { story: story() });
    chips.innerHTML = '';
    suggested_requests.forEach((r) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.textContent = r;
      chip.onclick = () => runOp('followup', { suggested_request: r });
      chips.appendChild(chip);
    });
  } catch (e) {
    chips.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  } finally {
    setPending(-1);
  }
};

function truncate(s, n) { return s.length > n ? s.slice(0, n) + '…' : s; }
function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

loadState();
renderVersion();
if (story().trim()) $('start-box').open = false;
