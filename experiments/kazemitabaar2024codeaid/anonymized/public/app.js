// Frontend for System X. Each human step of design.json is an interaction here; comments name the process and identifiers.

// ---------------------------------------------------------------- tools offered per mode
const TOOLS = {
  assistant: [
    { id: 'p1', label: 'General question', fields: [['question', 'textarea', 'Ask anything about Python… e.g. "How do I count words in a string?"']], submit: 'Ask' },
    { id: 'p6', label: 'Question about code', fields: [['code', 'code', 'Paste your code'], ['question', 'textarea', 'Your question about this code']], submit: 'Ask' },
    { id: 'p7', label: 'Help write code', fields: [['request', 'textarea', 'Describe what you want your program to do']], submit: 'Get pseudocode' },
    { id: 'p8', label: 'Explain code', fields: [['code', 'code', 'Paste the code to explain']], submit: 'Explain' },
    { id: 'p10', label: 'Help fix code', fields: [['code', 'code', 'Paste your code'], ['issue', 'textarea', 'What goes wrong? What did you expect?']], submit: 'Fix' },
  ],
  tutor: [
    { id: 'p15', label: 'Ask the tutor', fields: [['question', 'textarea', 'What would you like to understand?']], submit: 'Ask' },
    { id: 'p16', label: 'Question about my code', fields: [['code', 'code', 'Paste your code'], ['question', 'textarea', 'Your question']], submit: 'Ask' },
    { id: 'p17', label: 'Break down a task', fields: [['task', 'textarea', 'Paste the task / assignment description']], submit: 'Break it down' },
    { id: 'p18', label: 'Explain code', fields: [['code', 'code', 'Paste the code to explain']], submit: 'Explain' },
    { id: 'p19', label: 'Hints for a bug', fields: [['code', 'code', 'Paste your code'], ['issue', 'textarea', 'What goes wrong?']], submit: 'Get hints' },
  ],
};
const ALL_TOOLS = Object.fromEntries([...TOOLS.assistant, ...TOOLS.tutor].map((t) => [t.id, t]));
const P20 = { example: 'Code example', usage: 'Used in a program' };
const P21 = { simpler: 'Simpler', deeper: 'Go deeper', analogy: 'Analogy' };

// ---------------------------------------------------------------- state
const store = JSON.parse(localStorage.getItem('systemx') || '{}');
const state = { mode: store.mode || 'assistant', tool: store.tool || { assistant: 'p1', tutor: 'p15' }, cards: store.cards || [], drafts: {} };
state.cards.forEach((c) => { if (c.status === 'loading') c.status = 'error', c.error = 'Interrupted (page reloaded). Regenerate to try again.'; });
const save = () => localStorage.setItem('systemx', JSON.stringify({ mode: state.mode, tool: state.tool, cards: state.cards.slice(0, 50) }));

async function api(path, body) {
  const res = await fetch(`/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: 'bad response' }));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// ---------------------------------------------------------------- helpers
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const prose = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
const KW = /\b(def|return|if|elif|else|for|while|in|not|and|or|import|from|as|class|try|except|finally|with|lambda|None|True|False|break|continue|pass|yield|raise|global|is)\b/g;
function highlight(line) {
  // strings, comments, keywords, numbers — on escaped text, via placeholders
  const toks = [];
  const keep = (cls) => (m) => { toks.push(`<span class="${cls}">${m}</span>`); return `\u0000${String.fromCharCode(0xe000 + toks.length - 1)}\u0000`; };
  let s = esc(line);
  s = s.replace(/(&quot;|&#39;)(?:(?!\1).)*\1/g, keep('str'));
  s = s.replace(/#.*$/, keep('com'));
  s = s.replace(KW, keep('kw')).replace(/\b\d+(\.\d+)?\b/g, keep('num'));
  return s.replace(/\u0000(.)\u0000/g, (_, c) => toks[c.charCodeAt(0) - 0xe000]);
}
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Code view with line selection (processes 3, 9, 11): clicking a line = [human select] -> r11/r39/r50 (selection numeric);
 * the explanation shown = [tool_1 select] -> r12/r40/r51.
 */
function codeView(card, key, code, records, labels) {
  const has = new Set((records || []).map((r) => r.line));
  const sel = card.ui?.[key];
  const rows = String(code).split('\n').map((l, i) => {
    const n = i + 1;
    const lab = labels ? labels[i] : '';
    return `<div class="ln ${has.has(n) ? 'has' : ''} ${sel === n ? 'sel' : ''} ${lab}" data-card="${card.id}" data-key="${key}" data-line="${n}">` +
      `<span class="no">${n}</span><span class="mark">${has.has(n) ? '●' : ''}</span><span class="src">${highlight(labels ? l.slice(2) : l) || ' '}</span></div>`;
  }).join('');
  const explanation = sel ? selectLine(records, sel) : null;
  return `<div class="code">${rows}</div>` +
    (records ? `<div class="line-exp">${explanation ? `<b>Line ${sel}:</b> ${prose(explanation)}` : `<span class="muted">${records.length ? 'Click a marked line (●) to see its explanation.' : 'No line explanations.'}</span>`}</div>` : '');
}
const selectLine = (records, n) => (records || []).filter((r) => r.line === n).map((r) => r.text).join(' ') || null;

// ---------------------------------------------------------------- rendering
function renderChrome() {
  document.querySelectorAll('.mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
  document.body.dataset.mode = state.mode;
  const current = state.tool[state.mode];
  $('#tools').innerHTML = TOOLS[state.mode].map((t) => `<button type="button" data-tool="${t.id}" class="${t.id === current ? 'active' : ''}">${t.label}</button>`).join('');
  const tool = ALL_TOOLS[current];
  const d = state.drafts[current] || {};
  $('#form').innerHTML = tool.fields.map(([name, type, ph]) =>
    `<label>${name}<textarea name="${name}" class="${type === 'code' ? 'mono' : ''}" rows="${type === 'code' ? 10 : 4}" placeholder="${esc(ph)}" spellcheck="${type !== 'code'}">${esc(d[name] || '')}</textarea></label>`).join('') +
    `<button type="submit" class="primary">${tool.submit}</button><p class="hint">${state.mode === 'tutor' ? 'Tutor mode helps you reason; it won\'t write your solution.' : 'Assistant mode answers directly.'}</p>`;
}

function renderFeed() {
  const cards = state.cards.filter((c) => c.mode === state.mode);
  $('#feed').innerHTML = cards.length ? cards.map(renderCard).join('') : `<div class="empty">No questions yet. Pick a tool on the left.</div>`;
}

function renderCard(c) {
  const tool = ALL_TOOLS[c.process];
  const head = `<div class="card-head"><span class="tag">${tool.label}</span><span class="muted">${new Date(c.at).toLocaleTimeString()}</span>
    <button class="ghost small" data-act="regen" data-card="${c.id}" ${c.status === 'loading' ? 'disabled' : ''}>Regenerate</button>
    <button class="ghost small" data-act="remove" data-card="${c.id}">✕</button></div>`;
  const input = Object.entries(c.input).map(([k, v]) => k === 'code' ? `<details><summary>your code</summary><pre class="mono small">${esc(v)}</pre></details>` : `<div class="q">${esc(v)}</div>`).join('');
  let body = '';
  if (c.status === 'loading') body = `<div class="loading"><span class="spin"></span>${esc(c.step || 'Thinking…')}</div>`;
  else if (c.status === 'error') body = `<div class="error">⚠ ${esc(c.error)}</div>`;
  else if (!c.data) body = '';
  else body = (BODY[c.process] || (() => ''))(c, c.data);
  return `<article class="card" id="${c.id}">${head}${input}${body}</article>`;
}

const followupBox = (c, role) => {
  const card = role === 'model_1' ? c.data.r64 : c.data.r7;
  const thread = (card.thread || []).map((t) => `<div class="turn"><div class="q">${esc(t.question)}</div>${prose(t.answer)}</div>`).join('');
  return `<div class="thread">${thread}</div>
    ${c.ui?.followLoading ? `<div class="loading"><span class="spin"></span>Answering follow-up…</div>` : ''}
    ${c.ui?.followError ? `<div class="error">⚠ ${esc(c.ui.followError)}</div>` : ''}
    <form class="followup" data-card="${c.id}" data-role="${role}">
      <textarea name="q" rows="2" placeholder="Ask a follow-up…">${esc(state.drafts[c.id] || '')}</textarea>
      <button class="primary small" ${c.ui?.followLoading ? 'disabled' : ''}>Send</button>
    </form>`;
};

const ratingBox = (c) => {
  const r = c.ui?.rating;
  return `<div class="rating">Was this helpful?
    <button class="ghost small ${r?.rating === 'up' ? 'on' : ''}" data-act="rate" data-v="up" data-card="${c.id}">👍</button>
    <button class="ghost small ${r?.rating === 'down' ? 'on' : ''}" data-act="rate" data-v="down" data-card="${c.id}">👎</button>
    ${r && !r.saved ? `<input class="comment" data-card="${c.id}" placeholder="Optional comment" value="${esc(r.comment || '')}"><button class="small" data-act="rate-save" data-card="${c.id}">Submit</button>` : ''}
    ${r?.saved ? '<span class="muted">Thanks — feedback saved.</span>' : ''}</div>`;
};

const BODY = {
  // P1 + P2/P3 + P4/P5 + P12/P13 + P14
  p1: (c, d) => {
    const doc = c.ui?.doc;
    return `${prose(d.r7.answer)}
      <h4>Example</h4>${codeView(c, 'line', d.r4, d.r10)}
      ${d.r9 ? `<p class="overview">${esc(d.r9)}</p>` : c.ui?.p2Loading ? `<div class="loading"><span class="spin"></span>Explaining the example line by line…</div>` : c.ui?.p2Error ? `<div class="error">⚠ ${esc(c.ui.p2Error)} <button class="small" data-act="p2" data-card="${c.id}">Retry</button></div>` : ''}
      <h4>Functions used</h4><div class="chips">${d.r5.map((k) => {
        const hit = d.r14.find((x) => x.query === k);
        return `<button class="chip ${hit ? 'doc' : 'nodoc'} ${doc?.query === k ? 'on' : ''}" data-act="doc" data-card="${c.id}" data-k="${esc(k)}" ${hit ? '' : 'disabled title="No documentation entry"'}>${esc(k)}</button>`;
      }).join('')}</div>
      ${doc ? `<div class="doc"><code>${esc(doc.signature)}</code><p>${esc(doc.summary)}</p><pre class="mono small">${esc(doc.example)}</pre></div>` : ''}
      <h4>Follow-up</h4><div class="chips">${d.r6.map((s, i) => `<button class="chip sug" data-act="suggest" data-card="${c.id}" data-i="${i}">${esc(s)}</button>`).join('')}</div>
      ${followupBox(c, 'model_2')}${ratingBox(c)}`;
  },
  p6: (c, d) => `${prose(d.r20)}
    <h4>Illustration, line by line</h4><p class="overview">${esc(d.r24)}</p>${recordTable(d.r25)}
    ${d.r22.length ? `<h4>You might also ask</h4><ul>${d.r22.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}`,
  p7: (c, d) => `<p class="overview">${esc(d.r31)}</p><h4>Pseudocode</h4>${recordTable(d.r32)}
    ${d.r29.length ? `<h4>Tips</h4><ul>${d.r29.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}`,
  p8: (c, d) => `<p>${esc(d.r36)}</p>${codeView(c, 'line', d.r33, d.r38)}
    ${d.r37.length ? `<h4>Concepts</h4><div class="chips">${d.r37.map((s) => `<span class="chip static">${esc(s)}</span>`).join('')}</div>` : ''}`,
  p10: (c, d) => `<p><b>What was wrong:</b> ${esc(d.r45)}</p>
    ${d.r48.every((l) => l === 'unchanged') ? '<p class="muted">No changes were needed.</p>' : ''}
    <div class="legend"><span class="added">+ added</span><span class="removed">− removed</span></div>
    ${codeView(c, 'line', d.r47, d.r49, d.r48)}
    <details><summary>Copy fixed code</summary><pre class="mono small">${esc(d.r44)}</pre></details>`,
  // P15 + P20/21/22 + P23
  p15: (c, d) => `<div class="selectable" data-card="${c.id}">${prose(d.r62)}
      ${d.r63.length ? `<h4>Key points</h4><ul>${d.r63.map((s) => `<li>${prose(s).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul>` : ''}</div>
    <p class="hint">Highlight any part of the answer to explore it.</p>
    ${(c.explore || []).map(renderExploration).join('')}
    ${followupBox(c, 'model_1')}`,
  p16: (c, d) => prose(d.r68),
  p17: (c, d) => `<p class="overview">${esc(d.r72)}</p><ol class="steps">${d.r71.map((s, i) =>
    `<li><label><input type="checkbox" data-act="step" data-card="${c.id}" data-i="${i}" ${c.ui?.done?.[i] ? 'checked' : ''}> ${prose(s).replace(/^<p>|<\/p>$/g, '')}</label></li>`).join('')}</ol>`,
  p18: (c, d) => `<p>${esc(d.r76)}</p>${codeView(c, 'line', d.r73, d.r77)}`,
  p19: (c, d) => {
    const shown = c.ui?.hints ?? 1;
    return `<ol class="hints">${d.r82.slice(0, shown).map((h) => `<li>${prose(h).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ol>
      ${shown < d.r82.length ? `<button class="small" data-act="hint" data-card="${c.id}">Show next hint (${shown}/${d.r82.length})</button>` : '<span class="muted">All hints shown.</span>'}`;
  },
};

const recordTable = (rows) => rows.length
  ? `<table class="records"><tbody>${rows.map((r) => `<tr><td class="no">${r.line}</td><td class="mono">${highlight(r.code || '')}</td><td>${prose(r.text)}</td></tr>`).join('')}</tbody></table>`
  : '<p class="muted">No line explanations.</p>';

function renderExploration(e) {
  const kind = e.process === 'p20' ? P20[e.choice] : e.process === 'p21' ? P21[e.choice] : 'Question';
  let out = '';
  if (e.status === 'loading') out = `<div class="loading"><span class="spin"></span>Working…</div>`;
  else if (e.status === 'error') out = `<div class="error">⚠ ${esc(e.error)}</div>`;
  else if (e.process === 'p20') out = `<div class="code">${e.r86.split('\n').map((l, i) => `<div class="ln"><span class="no">${i + 1}</span><span class="src">${highlight(l) || ' '}</span></div>`).join('')}</div>${prose(e.r87)}`;
  else out = prose(e.r91 || e.r95);
  return `<div class="explore"><div class="explore-head"><span class="tag">${esc(kind)}</span><span class="quote">“${esc(e.selection.slice(0, 160))}${e.selection.length > 160 ? '…' : ''}”</span>${e.question ? `<span class="q">${esc(e.question)}</span>` : ''}</div>${out}</div>`;
}

function render() { renderChrome(); renderFeed(); save(); }
const rerenderFeed = () => { renderFeed(); save(); };
const findCard = (id) => state.cards.find((c) => c.id === id);

// ---------------------------------------------------------------- running processes
const STEPS = {
  p1: 'Writing an answer and example…', p6: 'Answering, then explaining the illustration line by line…', p7: 'Writing pseudocode, then explaining it…',
  p8: 'Annotating the code…', p10: 'Fixing the code, diffing, then explaining each change…',
  p15: 'Thinking…', p16: 'Reading your code…', p17: 'Breaking the task down…', p18: 'Annotating the code…', p19: 'Finding hints…',
};

async function run(card) {
  card.status = 'loading'; card.step = STEPS[card.process]; card.ui = {}; card.explore = [];
  rerenderFeed();
  try {
    card.data = await api(card.process, card.input);
    card.status = 'done';
    if (card.process === 'p1') runP2(card); // P2 continues from P1 through r4
  } catch (e) { card.status = 'error'; card.error = e.message; }
  rerenderFeed();
}

// Process 2: r4 -> [model_2 translate]~ -> r8 -> [tool_1 extract] -> r9 + r10*
async function runP2(card) {
  card.ui.p2Loading = true; card.ui.p2Error = null; rerenderFeed();
  try { Object.assign(card.data, await api('p2', { code: card.data.r4 })); }
  catch (e) { card.ui.p2Error = e.message; }
  card.ui.p2Loading = false; rerenderFeed();
}

// ---------------------------------------------------------------- events
document.querySelector('.modes').addEventListener('click', (e) => {
  const m = e.target.closest('.mode'); if (!m) return;
  state.mode = m.dataset.mode; render();
});
$('#tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]'); if (!b) return;
  state.tool[state.mode] = b.dataset.tool; render();
});
$('#form').addEventListener('input', (e) => {
  const t = state.tool[state.mode];
  (state.drafts[t] ||= {})[e.target.name] = e.target.value;
});
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  const process = state.tool[state.mode];
  const input = Object.fromEntries(new FormData(e.target));
  if (Object.values(input).some((v) => !String(v).trim())) { alert('Please fill in every field.'); return; }
  const card = { id: 'c' + uid(), mode: state.mode, process, input, at: Date.now(), ui: {}, status: 'loading', step: STEPS[process] };
  state.cards.unshift(card);
  state.drafts[process] = {};
  render();
  run(card);
});
$('#clear').addEventListener('click', () => { if (confirm('Remove all cards?')) { state.cards = []; render(); } });

$('#feed').addEventListener('input', (e) => {
  if (e.target.matches('.followup textarea')) state.drafts[e.target.closest('form').dataset.card] = e.target.value;
  if (e.target.matches('.comment')) { const c = findCard(e.target.dataset.card); c.ui.rating.comment = e.target.value; }
});

$('#feed').addEventListener('click', async (e) => {
  const ln = e.target.closest('.ln[data-line]');
  if (ln) { // processes 3 / 9 / 11: [human select] a line number
    const c = findCard(ln.dataset.card);
    const n = Number(ln.dataset.line);
    c.ui[ln.dataset.key] = c.ui[ln.dataset.key] === n ? null : n;
    return rerenderFeed();
  }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const c = findCard(b.dataset.card);
  switch (b.dataset.act) {
    case 'regen': return run(c);
    case 'remove': state.cards = state.cards.filter((x) => x !== c); return rerenderFeed();
    case 'p2': return runP2(c);
    case 'doc': { // process 5: [human select] keyword r15 -> [tool_1 select] r16 from r14*
      const k = b.dataset.k;
      c.ui.doc = c.ui.doc?.query === k ? null : c.data.r14.find((d) => d.query === k) || null;
      return rerenderFeed();
    }
    case 'suggest': { // process 13: [human select] suggestion r6 -> r55_1, which the user can then [human modify] -> r55_2
      state.drafts[c.id] = c.data.r6[Number(b.dataset.i)];
      rerenderFeed();
      const ta = $(`#${c.id} .followup textarea`); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
      return;
    }
    case 'rate': c.ui.rating = { rating: b.dataset.v, comment: c.ui.rating?.comment || '', saved: false }; return rerenderFeed();
    case 'rate-save': // process 14: [human evaluate] -> r58
      try { await api('p14', { cardId: c.data.r7.id, ...c.ui.rating }); c.ui.rating.saved = true; } catch (err) { alert(err.message); }
      return rerenderFeed();
    case 'hint': c.ui.hints = (c.ui.hints ?? 1) + 1; return rerenderFeed();
    case 'step': (c.ui.done ||= {})[b.dataset.i] = b.checked; return save();
  }
});

// processes 12 / 13 / 23: follow-up loop back to r7 / r64
$('#feed').addEventListener('submit', async (e) => {
  if (!e.target.matches('.followup')) return;
  e.preventDefault();
  const c = findCard(e.target.dataset.card);
  const role = e.target.dataset.role;
  const question = (state.drafts[c.id] || '').trim();
  if (!question) return;
  const key = role === 'model_1' ? 'r64' : 'r7';
  c.ui.followLoading = true; c.ui.followError = null; rerenderFeed();
  try {
    const { card } = await api('followup', { role, card: c.data[key], question });
    c.data[key] = card; state.drafts[c.id] = '';
  } catch (err) { c.ui.followError = err.message; }
  c.ui.followLoading = false; rerenderFeed();
});

// ---------------------------------------------------------------- processes 20–22: select text in a tutor answer
const pop = $('#popover');
let pending = null;
document.addEventListener('mouseup', (e) => {
  if (pop.contains(e.target)) return;
  const sel = window.getSelection();
  const text = sel.toString().trim();
  const host = sel.rangeCount && sel.anchorNode && sel.anchorNode.parentElement?.closest('.selectable');
  if (!text || !host || !host.contains(sel.focusNode)) { pop.hidden = true; return; }
  pending = { cardId: host.dataset.card, selection: text.slice(0, 2000) }; // r83 / r88 / r92 (selection language)
  const r = sel.getRangeAt(0).getBoundingClientRect();
  pop.innerHTML = `<div class="pop-row"><span>Show:</span>${Object.entries(P20).map(([k, v]) => `<button data-p="p20" data-choice="${k}">${v}</button>`).join('')}</div>
    <div class="pop-row"><span>Explain:</span>${Object.entries(P21).map(([k, v]) => `<button data-p="p21" data-choice="${k}">${v}</button>`).join('')}</div>
    <form class="pop-row" id="p22form"><input name="q" placeholder="Ask about this…"><button>Ask</button></form>`;
  pop.style.top = `${window.scrollY + r.bottom + 6}px`;
  pop.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.innerWidth - 380))}px`;
  pop.hidden = false;
});
pop.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]'); if (!b) return;
  explore(b.dataset.p, { choice: b.dataset.choice }); // [human specify] r84 / r89 (instruction categorical)
});
pop.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = new FormData(e.target).get('q').trim();
  if (q) explore('p22', { question: q }); // [human specify] r93 (instruction language)
});
async function explore(process, extra) {
  pop.hidden = true;
  const c = findCard(pending.cardId);
  const ex = { id: uid(), process, selection: pending.selection, ...extra, status: 'loading' };
  (c.explore ||= []).push(ex);
  window.getSelection().removeAllRanges();
  rerenderFeed();
  try { Object.assign(ex, await api(process, { selection: ex.selection, ...extra }), { status: 'done' }); }
  catch (err) { Object.assign(ex, { status: 'error', error: err.message }); }
  rerenderFeed();
}

render();
