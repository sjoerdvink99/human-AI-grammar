// System X frontend. Human steps of the design: specify (forms), select (hover/click on lines,
// functions, keywords, suggestions), modify (editing a chosen suggestion), evaluate (usefulness rating).

const $ = (s, r = document) => r.querySelector(s);
const sessionId = localStorage.sessionId || (localStorage.sessionId = crypto.randomUUID());
const state = { version: 'v2', mode: 'general', pending: new Set() };

// ------------------------------------------------------------------ helpers
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Minimal Markdown: paragraphs, bullet/numbered lists, **bold**, *italic*, `code`. */
function md(text) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/_\((code withheld)\)_/g, '<i class="muted">($1)</i>');
  const out = [];
  let list = null;
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!list) { list = []; out.push(list); } list.push(inline(m[1])); continue; }
    list = null;
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.map((i) => `<li>${i}</li>`).join('')}</ul>` : x)).join('');
}

/** Tiny C syntax highlighter (one line). */
const KW = new Set('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL size_t FILE'.split(' '));
function highlightC(line) {
  if (/^\s*#/.test(line)) return `<span class="tk-pp">${esc(line)}</span>`;
  const re = /(\/\/.*$|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;
  let out = '', last = 0;
  for (const m of line.matchAll(re)) {
    out += esc(line.slice(last, m.index));
    const t = m[0];
    const cls = t.startsWith('//') || t.startsWith('/*') ? 'com' : /^["']/.test(t) ? 'str' : /^\d/.test(t) ? 'num' : KW.has(t) ? 'kw' : null;
    out += cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t);
    last = m.index + t.length;
  }
  return out + esc(line.slice(last));
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-session': sessionId },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ error: 'Bad response' }));
  if (res.status === 409) { (data.pendingFeedback || []).forEach((id) => state.pending.add(id)); updateGate(); }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ------------------------------------------------------------------ gate (process 14)
function updateGate() {
  const blocked = state.version === 'v2' && state.pending.size > 0;
  $('#gate').classList.toggle('hidden', !blocked);
  document.querySelectorAll('.gated').forEach((b) => { b.disabled = b.dataset.v2 === '1' && state.pending.size > 0; });
}

/** Process 14 — Provide Usefulness Feedback: mandatory 5-point rating, optional reason. */
function feedbackWidget(responseId) {
  state.pending.add(responseId);
  let rating = 0;
  const submit = el('button', { class: 'primary', type: 'button', disabled: true }, 'Submit rating');
  const stars = el('div', { class: 'stars', role: 'radiogroup', 'aria-label': 'Usefulness 1 to 5' });
  for (let i = 1; i <= 5; i++) {
    stars.append(el('button', {
      type: 'button', title: `${i}`, onclick: () => {
        rating = i; submit.disabled = false;
        [...stars.children].forEach((b, j) => b.classList.toggle('on', j < i));
      },
    }, String(i)));
  }
  const reason = el('input', { type: 'text', placeholder: 'Why? (optional)' });
  const box = el('div', { class: 'feedback required' },
    el('div', { class: 'row' }, el('b', {}, 'How useful was this response?'), stars,
      el('span', { class: 'scale' }, '1 = not useful · 5 = very useful')),
    el('div', { class: 'row', style: 'margin-top:8px' }, reason, submit));
  submit.onclick = async () => {
    submit.disabled = true;
    try {
      await api('/api/feedback', { responseId, rating, reason: reason.value });
      state.pending.delete(responseId);
      box.replaceChildren(el('span', { class: 'muted' }, `Thanks — you rated this ${rating}/5.`));
      box.classList.remove('required');
      updateGate();
    } catch (e) { submit.disabled = false; alert(e.message); }
  };
  updateGate();
  return box;
}

// ------------------------------------------------------------------ inspection views (processes 3, 9, 11)
/**
 * Lines with hover-to-reveal explanations. Explanations are already in the parsed response;
 * hovering only looks them up (tool_1 select), no model call.
 * rows: [{ html, cls?, key?, insert?, label? }]; lookup: key -> html for side panel.
 */
function inspectView(rows, lookup, { prose = false, placeholder = 'Hover over a highlighted line to see its explanation.' } = {}) {
  const side = el('div', { class: 'side' }, placeholder);
  const box = el('div', { class: 'lines' + (prose ? ' prose' : '') });
  let n = 0;
  const select = (row, key) => {
    box.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
    box.querySelectorAll(`[data-key="${key}"]`).forEach((x) => x.classList.add('active'));
    side.innerHTML = lookup(key);
    side.classList.add('filled');
  };
  for (const r of rows) {
    if (r.insert) {
      const ins = el('span', { class: 'ins', tabindex: 0 }, '+ code missing here');
      const row = el('div', { class: 'ln insert', 'data-key': r.key }, ins);
      ins.addEventListener('mouseenter', () => select(row, r.key));
      ins.addEventListener('focus', () => select(row, r.key));
      box.append(row);
      continue;
    }
    n++;
    const has = r.key != null;
    const row = el('div', { class: `ln ${has ? 'has' : ''} ${r.cls || ''}`, 'data-key': has ? r.key : null, tabindex: has ? 0 : null },
      el('span', { class: 'num' }, n), el('span', { class: 'txt', html: r.html || ' ' }));
    if (has) { row.addEventListener('mouseenter', () => select(row, r.key)); row.addEventListener('focus', () => select(row, r.key)); }
    box.append(row);
  }
  return el('div', { class: 'inspect' }, box, side);
}

/** Process 3 — Inspect Pseudocode Line. */
function pseudocodeView(pseudocode, explanations) {
  const byLine = new Map(explanations.map((e) => [e.line, e.explanation]));
  const rows = pseudocode.split('\n').map((t, i) => ({ html: esc(t), key: byLine.has(i + 1) ? i + 1 : null }));
  return inspectView(rows, (k) => md(byLine.get(k)), { prose: true, placeholder: 'Hover over a pseudocode line to see what it does.' });
}

/** Process 9 — Inspect Code Explanation. */
function explainedCodeView(code, explanations) {
  const byLine = new Map(explanations.map((e) => [e.line, e.explanation]));
  const rows = code.split('\n').map((t, i) => ({ html: highlightC(t), key: byLine.has(i + 1) ? i + 1 : null }));
  return inspectView(rows, (k) => md(byLine.get(k)));
}

/** Process 11 — Inspect Suggested Code Fix. */
function fixView(code, fixes) {
  const lineLabel = new Map();
  for (const f of fixes) for (const ln of f.lines) lineLabel.set(ln, f);
  const inserts = new Map();
  for (const f of fixes) if (f.kind === 'added') inserts.set(f.insertAfter, [...(inserts.get(f.insertAfter) || []), f]);
  const rows = [];
  const pushIns = (k) => (inserts.get(k) || []).forEach((f) => rows.push({ insert: true, key: f.id }));
  pushIns(0);
  code.split('\n').forEach((t, i) => {
    const f = lineLabel.get(i + 1);
    rows.push({ html: highlightC(t), key: f ? f.id : null, cls: f ? f.kind : '' });
    pushIns(i + 1);
  });
  const byId = new Map(fixes.map((f) => [f.id, f]));
  const view = inspectView(rows, (k) => {
    const f = byId.get(Number(k));
    const what = { modified: 'Change needed', removed: 'Remove or rethink', added: 'Something is missing' }[f.kind];
    return `<span class="kind ${f.kind}">${what}</span>${md(f.explanation)}`;
  }, { placeholder: 'Hover over a highlighted line or a "+" marker to see a hint.' });
  return [view, el('div', { class: 'legend' },
    el('span', {}, el('span', { class: 'kind modified' }, 'modify'), 'line needs changes'),
    el('span', {}, el('span', { class: 'kind removed' }, 'remove'), 'line should not be there'),
    el('span', {}, el('span', { class: 'kind added' }, '+ add'), 'code is missing'))];
}

// ------------------------------------------------------------------ function docs (processes 4, 5)
const popover = $('#popover');
function showDoc(btn, doc) {
  popover.innerHTML = `<b style="font-family:var(--mono)">${esc(doc.name)}</b> <span class="muted">${esc(doc.header)}</span>
    <dl><dt>Prototype</dt><dd><pre>${esc(doc.prototype)}</pre></dd>
    <dt>Usage</dt><dd>${esc(doc.usage)}</dd>
    <dt>Return value</dt><dd>${esc(doc.returns)}</dd>
    <dt>Example</dt><dd><pre>${esc(doc.example)}</pre></dd></dl>`;
  popover.classList.remove('hidden');
  const r = btn.getBoundingClientRect();
  const top = r.bottom + 6 + popover.offsetHeight > innerHeight ? r.top - popover.offsetHeight - 6 : r.bottom + 6;
  popover.style.top = `${Math.max(6, top)}px`;
  popover.style.left = `${Math.min(r.left, innerWidth - popover.offsetWidth - 10)}px`;
}
const hideDoc = () => popover.classList.add('hidden');

/** Function buttons; hovering a documented one reveals retrieved documentation (process 5). */
function functionList(functions) {
  if (!functions?.length) return null;
  return el('section', {}, el('h3', {}, 'Relevant C functions'),
    el('div', { class: 'fn-list' }, functions.map((f) => f.documented
      ? el('button', { class: 'fn doc', type: 'button', onmouseenter: (e) => showDoc(e.currentTarget, f.doc), onfocus: (e) => showDoc(e.currentTarget, f.doc), onmouseleave: hideDoc, onblur: hideDoc }, f.name + '()')
      : el('span', { class: 'fn nodoc', title: 'No documentation in the local library database' }, f.name + '()'))));
}

// ------------------------------------------------------------------ follow-ups (processes 12, 13, 23)
function followUpSection(threadId, version, suggestions = []) {
  const log = el('div', { class: 'thread' });
  const input = el('input', { type: 'text', placeholder: 'Ask a follow-up question…' });
  let suggested = false;
  input.addEventListener('input', () => { if (!input.value.trim()) suggested = false; });
  const send = el('button', { class: 'ghost gated', type: 'button', 'data-v2': version === 'v2' ? '1' : '0' }, 'Ask');
  const chips = suggestions.length ? el('div', { class: 'suggestions' }, el('span', { class: 'muted', style: 'font-size:13px' }, 'Suggested:'),
    suggestions.map((s) => el('button', {
      class: 'chip', type: 'button',
      onclick: () => { input.value = s; suggested = true; input.focus(); }, // select -> field, student may modify
    }, s))) : null;
  const ask = async () => {
    const q = input.value.trim();
    if (!q) return;
    send.disabled = true;
    const msg = el('div', { class: 'msg student' }, q);
    const ans = el('div', { class: 'msg assistant loading' }, 'Thinking…');
    log.append(msg, ans);
    try {
      const r = await api('/api/followup', { threadId, question: q, suggested });
      ans.className = 'msg assistant answer';
      ans.innerHTML = md(r.answer);
      if (version === 'v2') ans.append(feedbackWidget(r.responseId));
      input.value = ''; suggested = false;
    } catch (e) { ans.className = 'msg assistant error'; ans.textContent = e.message; }
    send.disabled = false; updateGate();
  };
  send.onclick = ask;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!send.disabled) ask(); } });
  setTimeout(updateGate);
  return el('section', {}, el('h3', {}, 'Follow-up'), log, chips, el('div', { class: 'row', style: 'margin-top:8px;flex-wrap:nowrap' }, input, send));
}

// ------------------------------------------------------------------ V1 inline code exploration (processes 20–22)
function keywordAnswer(segments, threadId) {
  const exploreBox = el('div');
  const menu = el('div', { class: 'explore hidden' });
  const openMenu = (kw) => {
    const q = el('input', { type: 'text', placeholder: `Ask about ${kw}…` });
    const run = async (action, extra = {}) => {
      const out = el('div', { class: 'explore loading' }, `${kw}: working…`);
      exploreBox.prepend(out);
      try {
        const r = await api('/api/v1/explore', { threadId, keyword: kw, action, ...extra });
        out.className = 'explore';
        out.replaceChildren(el('h3', {}, `${kw} — ${action}`));
        if (r.code) out.append(el('pre', { class: 'plain', html: r.code.split('\n').map(highlightC).join('\n') }));
        out.append(el('div', { class: 'answer', html: md(r.explanation || r.documentation || r.answer) }));
      } catch (e) { out.className = 'explore error'; out.textContent = e.message; }
    };
    menu.replaceChildren(
      el('b', {}, `Explore “${kw}”`),
      el('div', { class: 'row' },
        el('button', { class: 'ghost', type: 'button', onclick: () => run('example') }, 'Generate example'),
        el('button', { class: 'ghost', type: 'button', onclick: () => run('documentation') }, 'Generate documentation')),
      el('div', { class: 'row', style: 'flex-wrap:nowrap' }, q,
        el('button', { class: 'ghost', type: 'button', onclick: () => q.value.trim() && run('question', { question: q.value.trim() }) }, 'Ask')));
    menu.classList.remove('hidden');
  };
  const p = el('div', { class: 'answer' });
  const para = el('p');
  for (const s of segments) para.append(s.keyword ? el('span', { class: 'kw', role: 'button', tabindex: 0, onclick: () => openMenu(s.text) }, s.text) : s.text);
  p.append(para);
  return [p, el('p', { class: 'muted', style: 'font-size:13px' }, 'Click a highlighted keyword to explore it.'), menu, exploreBox];
}

// ------------------------------------------------------------------ forms (human specify)
const FORMS = {
  general: { fields: [['question', 'Your question', 'textarea', 'e.g. How do I read a line of text and count the vowels?']], submit: 'Ask' },
  context: { fields: [['code', 'Your code', 'code'], ['question', 'Your question about this code', 'textarea', 'e.g. Why does my loop never end?']], submit: 'Ask about code' },
  write: { fields: [['requirements', 'What should your program do?', 'textarea', 'e.g. Read integers until 0 is entered and print their average.']], submit: 'Help me write it' },
  explain: { fields: [['code', 'Code to explain', 'code']], submit: 'Explain' },
  fix: { fields: [['code', 'Your buggy code', 'code'], ['context', 'What should it do? Error message?', 'textarea', 'e.g. It should print the sum of 1..10 but prints 45.']], submit: 'Help me fix it' },
};

function renderForm() {
  const f = FORMS[state.mode];
  const form = $('#request');
  form.replaceChildren();
  for (const [name, label, kind, ph] of f.fields) {
    const id = `f-${name}`;
    const input = el('textarea', { id, name, class: kind === 'code' ? 'code' : '', rows: kind === 'code' ? 10 : 3, placeholder: kind === 'code' ? '#include <stdio.h>\n\nint main(void) {\n    ...\n}' : ph, spellcheck: kind === 'code' ? 'false' : null });
    if (kind === 'code') input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); const s = input.selectionStart; input.setRangeText('    ', s, input.selectionEnd, 'end'); }
    });
    form.append(el('label', { for: id }, label), input);
  }
  form.append(el('div', { class: 'row' },
    el('button', { class: 'primary gated', type: 'submit', 'data-v2': state.version === 'v2' ? '1' : '0' }, f.submit),
    el('span', { class: 'muted', style: 'font-size:13px' }, state.version === 'v2' ? 'Redesigned version' : 'Initial version')));
  updateGate();
}

$('#request').addEventListener('submit', (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  for (const [k] of FORMS[state.mode].fields) if (k !== 'context' && !String(body[k] || '').trim()) return $(`#f-${k}`).focus();
  runRequest(state.version, state.mode, body);
});

// ------------------------------------------------------------------ cards
const TITLES = { general: 'General Question', context: 'Question from Code', write: 'Help Write Code', explain: 'Explain Code', fix: 'Help Fix Code' };

async function runRequest(version, mode, body) {
  const card = el('article', { class: 'card' });
  const header = el('div', { class: 'row', style: 'justify-content:space-between' },
    el('h3', {}, `${TITLES[mode]} · ${version.toUpperCase()}`));
  const lead = body.question || body.requirements || (mode === 'explain' ? 'Explain my code' : mode === 'fix' ? (body.context || 'Fix my code') : '');
  const content = el('div', {}, el('div', { class: 'loading' }, 'Generating a response…'));
  card.append(header, el('div', { class: 'question' }, lead), content);
  $('#history').prepend(card);
  try {
    const r = await api(`/api/${version}/${mode}`, body);
    content.replaceChildren(...render(version, mode, r, body));
    const regen = el('button', { class: 'ghost gated', type: 'button', 'data-v2': version === 'v2' ? '1' : '0', title: 'Ask again for a different response', onclick: () => runRequest(version, mode, body) }, '↻ Regenerate');
    header.append(regen);
    if (version === 'v2') card.append(feedbackWidget(r.responseId));
    updateGate();
  } catch (e) {
    content.replaceChildren(el('div', { class: 'error' }, e.message));
  }
}

function render(version, mode, r, body) {
  const out = [];
  if (version === 'v2') {
    if (mode === 'general') {
      out.push(el('div', { class: 'answer', html: md(r.answer) }));
      if (r.hasCode) {
        // Process 2 — triggered when General Question produced internal C code.
        const slot = el('section', {}, el('h3', {}, 'Pseudocode'), el('div', { class: 'loading' }, 'Converting the example into pseudocode…'));
        out.push(slot);
        api('/api/v2/pseudocode', { threadId: r.threadId }).then(
          (p) => slot.replaceChildren(el('h3', {}, 'Pseudocode'), pseudocodeView(p.pseudocode, p.explanations)),
          (e) => slot.replaceChildren(el('h3', {}, 'Pseudocode'), el('div', { class: 'error' }, e.message)));
      }
      out.push(functionList(r.functions), followUpSection(r.threadId, 'v2', r.followups));
    } else if (mode === 'context') {
      out.push(el('div', { class: 'answer', html: md(r.answer) }));
      if (r.pseudocode) out.push(el('section', {}, el('h3', {}, 'Pseudocode'), pseudocodeView(r.pseudocode, r.explanations)));
      out.push(functionList(r.functions), followUpSection(r.threadId, 'v2'));
    } else if (mode === 'write') {
      out.push(el('section', {}, el('h3', {}, 'Pseudocode — write the C code yourself'), pseudocodeView(r.pseudocode, r.explanations)));
      out.push(functionList(r.functions), followUpSection(r.threadId, 'v2'));
    } else if (mode === 'explain') {
      out.push(el('section', {}, el('h3', {}, 'Overview'), el('div', { class: 'answer', html: md(r.summary) })));
      out.push(el('section', {}, el('h3', {}, 'Line-by-line'), explainedCodeView(r.code, r.explanations)));
      out.push(functionList(r.functions), followUpSection(r.threadId, 'v2'));
    } else if (mode === 'fix') {
      out.push(el('section', {}, el('h3', {}, 'What needs to change'), el('div', { class: 'answer', html: md(r.summary) })));
      out.push(el('section', {}, el('h3', {}, r.fixes.length ? 'Your code with hints' : 'No line changes detected'), ...fixView(r.code, r.fixes)));
    }
  } else {
    if (mode === 'general') {
      out.push(...keywordAnswer(r.segments, r.threadId), followUpSection(r.threadId, 'v1'));
    } else if (mode === 'context') {
      out.push(el('div', { class: 'answer', html: md(r.answer) }));
    } else if (mode === 'write') {
      out.push(el('section', {}, el('h3', {}, 'Subgoals'), el('ol', { class: 'subgoals' }, r.subgoals.map((s) => el('li', {}, s)))));
      out.push(el('section', {}, el('h3', {}, 'Pseudocode'), el('pre', { class: 'plain' }, r.pseudocode)));
    } else if (mode === 'explain') {
      out.push(el('section', {}, el('h3', {}, 'Overview'), el('div', { class: 'answer', html: md(r.summary) })));
      out.push(el('section', {}, el('h3', {}, 'Line-by-line'), explainedCodeView(r.code, r.explanations)));
    } else if (mode === 'fix') {
      out.push(el('section', {}, el('h3', {}, 'Suggestions'), el('ul', {}, r.suggestions.map((s) => el('li', { html: md(s).replace(/^<p>|<\/p>$/g, '') })))));
    }
  }
  return out.filter(Boolean);
}

// ------------------------------------------------------------------ navigation
document.querySelectorAll('[data-version]').forEach((b) => b.addEventListener('click', () => {
  state.version = b.dataset.version;
  document.querySelectorAll('[data-version]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-checked', x === b); });
  renderForm();
}));
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  state.mode = b.dataset.mode;
  document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
  renderForm();
}));

renderForm();
// Responses left unrated in an earlier page load still block new V2 requests; offer the rating here.
api('/api/state').then((s) => {
  for (const id of s.pendingFeedback) {
    $('#history').prepend(el('article', { class: 'card' }, el('h3', {}, 'Earlier response'),
      el('div', { class: 'muted' }, 'You received a response before reloading the page. Please rate it to continue.'), feedbackWidget(id)));
  }
  updateGate();
}).catch(() => {});
