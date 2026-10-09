// System X frontend. Identifiers follow design.json (story, cursor, *_span, alternatives, ...).
const $ = (s, el = document) => el.querySelector(s);
const storyEl = $('#story');
const roundsEl = $('#rounds');

// ---------- story: artifact language, with versions (story_1 -> story_2) ----------
const state = {
  history: JSON.parse(localStorage.getItem('sx.history') || '[]'), // earlier versions, for Undo
};
storyEl.value = localStorage.getItem('sx.story') || '';

function getStory() {
  return storyEl.value;
}
function persist() {
  localStorage.setItem('sx.story', storyEl.value);
  localStorage.setItem('sx.history', JSON.stringify(state.history.slice(-50)));
  $('#version').textContent = state.history.length ? `version ${state.history.length + 1}` : '';
  $('#undo').disabled = !state.history.length;
}
/** Commit a new version of the story (model-assisted edits). Keeps the earlier version. */
function commitStory(next, selectStart, selectEnd) {
  state.history.push(getStory());
  storyEl.value = next;
  persist();
  storyEl.focus();
  if (selectStart != null) storyEl.setSelectionRange(selectStart, selectEnd);
  storyEl.classList.remove('flash');
  void storyEl.offsetWidth;
  storyEl.classList.add('flash');
  updateSelection();
}
$('#undo').onclick = () => {
  if (!state.history.length) return;
  storyEl.value = state.history.pop();
  persist();
  updateSelection();
};
storyEl.addEventListener('input', () => localStorage.setItem('sx.story', storyEl.value));

// ---------- cursor / span: selection spatial (human select on the story itself) ----------
function getCursor() {
  return { pos: storyEl.selectionEnd };
}
function getSpan() {
  const { selectionStart: start, selectionEnd: end } = storyEl;
  return end > start ? { start, end } : null;
}
function updateSelection() {
  const span = getSpan();
  document.querySelectorAll('.needs-sel').forEach((b) => (b.disabled = !span));
  const info = $('#selinfo');
  if (span) {
    const t = getStory().slice(span.start, span.end);
    info.textContent = `Selected (${t.length} chars): “${t.length > 80 ? t.slice(0, 77) + '…' : t}”`;
  } else {
    info.textContent = getStory() ? `Cursor at position ${storyEl.selectionEnd}` : '';
  }
}
['select', 'keyup', 'mouseup', 'input', 'focus'].forEach((e) => storyEl.addEventListener(e, updateSelection));
document.addEventListener('selectionchange', () => document.activeElement === storyEl && updateSelection());

// Re-locate a target in the current story if the writer edited while waiting.
function locateSpan(snapshot, span) {
  const cur = getStory();
  const sel = snapshot.slice(span.start, span.end);
  if (cur.slice(span.start, span.end) === sel) return span;
  const idx = cur.indexOf(sel);
  return idx >= 0 ? { start: idx, end: idx + sel.length } : null;
}
function locateCursor(snapshot, pos) {
  const cur = getStory();
  const anchor = snapshot.slice(Math.max(0, pos - 60), pos);
  if (cur.slice(pos - anchor.length, pos) === anchor) return pos;
  if (!anchor) return 0;
  const idx = cur.indexOf(anchor);
  return idx >= 0 ? idx + anchor.length : null;
}
// Join inserted text to its left neighbour with sensible whitespace.
function spaced(left, text) {
  if (!left || /\s$/.test(left) || /^[\s.,;:!?'")\]]/.test(text)) return text;
  return ' ' + text;
}

// ---------- API ----------
async function api(endpoint, payload) {
  const r = await fetch(`/api/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// ---------- rounds: one block per generative request (~), earlier rounds kept ----------
/**
 * spec: { title, context, endpoint, payload, render(bodyEl, data, roundEl) }
 */
function startRound(spec) {
  roundsEl.querySelectorAll('.round').forEach((r) => r.classList.add('old'));
  const el = $('#round-tpl').content.firstElementChild.cloneNode(true);
  $('.round-title', el).textContent = spec.title;
  $('.round-context', el).textContent = spec.context || '';
  $('.close', el).onclick = () => el.remove();
  $('.regen', el).onclick = () => run();
  roundsEl.prepend(el);
  const body = $('.round-body', el);
  async function run() {
    body.innerHTML = '<span class="spinner"></span><span class="muted">Generating…</span>';
    $('.regen', el).disabled = true;
    try {
      const data = await api(spec.endpoint, spec.payload);
      $('.round-prompt pre', el).textContent = data.prompt || '';
      body.innerHTML = '';
      spec.render(body, data, el);
    } catch (e) {
      body.innerHTML = '';
      const err = document.createElement('div');
      err.className = 'error';
      err.textContent = e.message;
      body.append(err);
    } finally {
      $('.regen', el).disabled = false;
    }
  }
  run();
  return el;
}

/**
 * Candidate cards. Clicking a card chooses it (human select); its text becomes
 * editable (human modify) before the writer applies it to the story.
 */
function renderCards(body, items, actionLabel, apply) {
  if (!items.length) {
    body.innerHTML = '<div class="error">The model returned no usable suggestions. Try ↻ Regenerate.</div>';
    return;
  }
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'card';
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = item;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const go = document.createElement('button');
    go.textContent = actionLabel;
    const cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    cancel.className = 'secondary';
    actions.append(go, cancel);
    card.append(text, actions);
    body.append(card);

    text.onclick = () => {
      if (card.classList.contains('chosen')) return;
      body.querySelectorAll('.card.chosen').forEach((c) => {
        c.classList.remove('chosen');
        $('.text', c).contentEditable = 'false';
      });
      card.classList.add('chosen');
      text.contentEditable = 'true';
      text.focus();
    };
    cancel.onclick = (e) => {
      e.stopPropagation();
      card.classList.remove('chosen');
      text.contentEditable = 'false';
      text.textContent = item;
    };
    go.onclick = (e) => {
      e.stopPropagation();
      const chosen = text.innerText.replace(/\n$/, '');
      if (!chosen.trim()) return;
      const err = apply(chosen);
      if (err) alert(err);
    };
  }
}

const quote = (s) => `“${s.length > 90 ? s.slice(0, 87) + '…' : s}”`;

// ---------- Process 1: Seed a story ----------
$('#btn-seed').onclick = () => {
  const writingPrompt = $('#writing-prompt').value.trim();
  if (!writingPrompt) return $('#writing-prompt').focus();
  startRound({
    title: 'Story opening',
    context: `Prompt: ${quote(writingPrompt)}`,
    endpoint: 'seed',
    payload: { writingPrompt },
    render(body, data) {
      renderCards(body, [data.opening], 'Start story with this', (opening) => {
        const cur = getStory();
        const next = cur.trim() ? opening + '\n\n' + cur : opening + ' ';
        const caret = cur.trim() ? opening.length : next.length;
        commitStory(next, caret, caret);
      });
    },
  });
};

// ---------- Process 2: Continue text ----------
$('#btn-continue').onclick = () => {
  const story = getStory();
  if (!story.trim()) return alert('The story is empty. Seed it or write something first.');
  const cursor = getCursor();
  startRound({
    title: 'Continuations',
    context: `At cursor after ${quote(story.slice(Math.max(0, cursor.pos - 60), cursor.pos) || '(start)')}`,
    endpoint: 'continue',
    payload: { story, cursor },
    render(body, data) {
      renderCards(body, data.items, 'Insert at cursor', (text) => {
        const pos = locateCursor(story, cursor.pos);
        if (pos == null) return 'The text around the cursor changed. Regenerate to get fresh suggestions.';
        const cur = getStory();
        const ins = spaced(cur.slice(0, pos), text);
        commitStory(cur.slice(0, pos) + ins + cur.slice(pos), pos, pos + ins.length);
      });
    },
  });
};

// ---------- Process 3 (+4): Replace selected text, incorporate a replacement ----------
$('#btn-replace').onclick = () => {
  const story = getStory();
  const span = getSpan();
  if (!span) return;
  startRound({
    title: 'Alternatives',
    context: `Replacing ${quote(story.slice(span.start, span.end))}`,
    endpoint: 'replace',
    payload: { story, span },
    render(body, data) {
      // Process 4: select an alternative, modify it, then story_1 -> story_2
      renderCards(body, data.items, 'Replace', (alternative) => {
        const s = locateSpan(story, span);
        if (!s) return 'The selected passage is no longer in the story.';
        const cur = getStory();
        commitStory(cur.slice(0, s.start) + alternative + cur.slice(s.end), s.start, s.start + alternative.length);
      });
    },
  });
};

// ---------- Process 5: Elaborate selected text ----------
$('#btn-elaborate').onclick = () => {
  const story = getStory();
  const span = getSpan();
  if (!span) return;
  startRound({
    title: 'Elaborations',
    context: `Elaborating ${quote(story.slice(span.start, span.end))}`,
    endpoint: 'elaborate',
    payload: { story, span },
    render(body, data) {
      renderCards(body, data.items, 'Insert after selection', (text) => {
        const s = locateSpan(story, span);
        if (!s) return 'The selected passage is no longer in the story.';
        const cur = getStory();
        const ins = spaced(cur.slice(0, s.end), text);
        commitStory(cur.slice(0, s.end) + ins + cur.slice(s.end), s.end, s.end + ins.length);
      });
    },
  });
};

// ---------- Process 6: Rewrite selected text ----------
function doRewrite() {
  const story = getStory();
  const span = getSpan();
  if (!span) return;
  const styleRequest = $('#style-request').value.trim();
  if (!styleRequest) return $('#style-request').focus();
  startRound({
    title: 'Rewrites',
    context: `Rewriting ${quote(story.slice(span.start, span.end))} to be ${quote(styleRequest)}`,
    endpoint: 'rewrite',
    payload: { story, span, styleRequest },
    render(body, data) {
      renderCards(body, data.items, 'Replace', (rewrite) => {
        const s = locateSpan(story, span);
        if (!s) return 'The selected passage is no longer in the story.';
        const cur = getStory();
        commitStory(cur.slice(0, s.start) + rewrite + cur.slice(s.end), s.start, s.start + rewrite.length);
      });
    },
  });
}
$('#btn-rewrite').onclick = doRewrite;
$('#style-request').addEventListener('keydown', (e) => e.key === 'Enter' && doRewrite());

// ---------- Process 7: custom writing request (and 8's follow-up) ----------
function requestRound(request, title) {
  const story = getStory();
  if (!story.trim()) return alert('The story is empty. Seed it or write something first.');
  startRound({
    title,
    context: `Request: ${quote(request)}`,
    endpoint: 'custom',
    payload: { story, request },
    render(body, data) {
      renderCards(body, [data.text], 'Insert at cursor', (text) => {
        const cur = getStory();
        const pos = storyEl.selectionEnd;
        const ins = spaced(cur.slice(0, pos), text);
        commitStory(cur.slice(0, pos) + ins + cur.slice(pos), pos, pos + ins.length);
      });
    },
  });
}
function doCustom() {
  const request = $('#custom-request').value.trim();
  if (!request) return $('#custom-request').focus();
  requestRound(request, 'Response');
}
$('#btn-custom').onclick = doCustom;
$('#custom-request').addEventListener('keydown', (e) => e.key === 'Enter' && doCustom());

// ---------- Process 8: generate and follow a suggested request ----------
$('#btn-meta').onclick = () => {
  const story = getStory();
  if (!story.trim()) return alert('The story is empty. Seed it or write something first.');
  startRound({
    title: 'Things you could ask',
    context: 'Click a question to ask it.',
    endpoint: 'meta',
    payload: { story },
    render(body, data) {
      if (!data.items.length) {
        body.innerHTML = '<div class="error">No suggestions returned. Try ↻ Regenerate.</div>';
        return;
      }
      for (const q of data.items) {
        const b = document.createElement('button');
        b.className = 'question';
        b.textContent = q;
        // human select -> tool compose -> model generate (submitted automatically)
        b.onclick = () => requestRound(q, 'Response to suggested request');
        body.append(b);
      }
    },
  });
};

persist();
updateSelection();
