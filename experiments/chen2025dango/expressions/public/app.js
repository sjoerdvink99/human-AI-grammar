// System X front end. State names follow the identifiers in design.json.
import { SAMPLE_TABLES } from './samples.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const MAX_RENDER_ROWS = 200;
const MAX_REPAIRS = 3;
const STORE_KEY = 'system-x-state-v1';

// ---------------- state ----------------
const blank = () => ({
  tables: [],             // tables_1*        [{name, columns, rows}]
  activeTable: null,
  demoTables: {},         // demo_tables_1*   {name: {name, columns:[{id,name}], rows:[{id,cells}]}}
  tableDiffs: [],         // table_diffs_1*
  chatInstruction: '',    // chat_instruction_1
  chatHistory: [],        // chat_history_1   [{role, kind?, text}]
  questions: [],          // questions_1*
  answers: {},            // answers_1*       {questionId: text}
  intent: '',             // intent_1
  plan: null,             // plan_1
  scriptVersions: [],     // script_1, script_2, … [{script, source, syntaxCheck, explanation}]
  current: -1,            // index into scriptVersions
  explanationDraft: null, // explanation_2 while the user edits it
  feedback: '',           // feedback_1
  pythonCode: '',         // python_code_1
  resultTables: [],       // result_tables_1*
  provenance: null,       // provenance_1
  tableNode: null,        // table_node_1
  runError: null,
});
let state = load();
const busy = { chat: '', script: '', run: '' };

function load() {
  try { return { ...blank(), ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }; } catch { return blank(); }
}
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* quota */ } }
const cur = () => state.scriptVersions[state.current] ?? null;

async function api(path, body) {
  const res = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}

function renderAll() { renderTables(); renderChat(); renderScript(); renderRun(); save(); }

// ---------------- tables & demonstrations (process 1) ----------------
function parseCsv(text) {
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const clean = rows.filter((r) => r.some((v) => v.trim() !== ''));
  const [header = [], ...body] = clean;
  return { columns: header.map((h, i) => h.trim() || `column_${i + 1}`), rows: body.map((r) => header.map((_, i) => coerce(r[i]))) };
}
function coerce(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === '') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}
function tableName(raw) {
  let n = raw.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'table';
  if (/^\d/.test(n)) n = 't_' + n;
  let k = n, i = 2;
  while (state.tables.some((t) => t.name === k)) k = `${n}_${i++}`;
  return k;
}
function addTables(list) {
  for (const t of list) state.tables.push(t);
  state.activeTable = list[0]?.name ?? state.activeTable;
  renderAll();
}

function startDemo(name) {
  const t = state.tables.find((x) => x.name === name);
  state.demoTables[name] = {
    name,
    columns: t.columns.map((c, id) => ({ id, name: c })),
    rows: t.rows.map((r, id) => ({ id, cells: [...r] })),
  };
  renderTables();
  save();
}

async function extractChanges() {
  busy.tables = 'Extracting changes…'; renderTables();
  try {
    const { tableDiffs } = await api('diffs', { tables: state.tables, demoTables: Object.values(state.demoTables) });
    state.tableDiffs = tableDiffs;
  } catch (e) { alert('Could not extract changes: ' + e.message); }
  busy.tables = ''; renderAll();
}

function diffText(d) {
  const v = (x) => (x === null || x === undefined || x === '' ? '∅' : esc(x));
  switch (d.kind) {
    case 'cell_changed': return `row ${d.row + 1}, <b>${esc(d.column)}</b>: ${v(d.before)} → ${v(d.after)}`;
    case 'row_deleted': return `deleted row ${d.row + 1} (${esc(Object.values(d.values).slice(0, 3).join(', '))}…)`;
    case 'row_added': return `added row (${esc(Object.values(d.values).slice(0, 3).join(', '))}…)`;
    case 'column_deleted': return `deleted column <b>${esc(d.column)}</b>`;
    case 'column_added': return `added column <b>${esc(d.column)}</b> (e.g. ${esc((d.examples ?? []).filter((x) => x !== null && x !== '').slice(0, 2).join(', ') || 'empty')})`;
    case 'column_renamed': return `renamed <b>${esc(d.column)}</b> → <b>${esc(d.after)}</b>`;
    case 'rows_reordered': return 'reordered rows';
    case 'columns_reordered': return 'reordered columns';
    default: return esc(JSON.stringify(d));
  }
}

function renderTables() {
  const tabs = $('#table-tabs');
  tabs.innerHTML = state.tables.map((t) => `<button class="tab ${t.name === state.activeTable ? 'active' : ''}" data-tab="${esc(t.name)}">${esc(t.name)}${state.demoTables[t.name] ? ' ✎' : ''}</button>`).join('');
  const t = state.tables.find((x) => x.name === state.activeTable);
  const demo = t && state.demoTables[t.name];
  const toolbar = $('#table-toolbar');
  if (!t) {
    toolbar.innerHTML = '';
    $('#table-view').innerHTML = '<p class="empty">No tables yet. Upload CSV files or load the sample tables.</p>';
  } else if (!demo) {
    toolbar.innerHTML = `<span class="muted">${t.rows.length} rows × ${t.columns.length} columns</span>
      <button class="btn" data-act="demo">Demonstrate an edit</button>
      <button class="btn ghost" data-act="remove-table">Remove table</button>`;
    $('#table-view').innerHTML = gridHtml(t.columns, t.rows, false);
  } else {
    toolbar.innerHTML = `<span class="badge demo">Demonstration copy — edit cells, headers, rows and columns</span>
      <button class="btn" data-act="add-row">+ row</button>
      <button class="btn" data-act="add-col">+ column</button>
      <button class="btn primary" data-act="extract">Extract changes</button>
      <button class="btn ghost" data-act="discard-demo">Discard demo</button>`;
    $('#table-view').innerHTML = demoGridHtml(demo);
  }
  const ds = state.tableDiffs;
  $('#diffs-view').innerHTML = (busy.tables ? `<p class="status">${busy.tables}</p>` : '') + (ds.length
    ? `<div class="diffs-head"><b>Demonstrated changes</b> <span class="muted">(${ds.length}, sent with your next request)</span> <button class="link" data-act="clear-diffs">clear</button></div>
       <ul>${ds.map((d) => `<li><span class="chip">${esc(d.table)}</span> ${diffText(d)}</li>`).join('')}</ul>`
    : '');
}

function gridHtml(columns, rows, compact) {
  const shown = rows.slice(0, MAX_RENDER_ROWS);
  return `<table class="grid ${compact ? 'compact' : ''}"><thead><tr><th class="rn">#</th>${columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${shown.map((r, i) => `<tr><td class="rn">${i + 1}</td>${r.map((v) => `<td class="${v === null || v === undefined ? 'null' : typeof v === 'number' ? 'num' : ''}">${v === null || v === undefined ? '∅' : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${rows.length > shown.length ? `<p class="muted">Showing ${shown.length} of ${rows.length} rows.</p>` : ''}`;
}

function demoGridHtml(demo) {
  const shown = demo.rows.slice(0, MAX_RENDER_ROWS);
  return `<table class="grid editing"><thead><tr><th class="rn"></th>${demo.columns.map((c, ci) => `<th class="${c.id === null ? 'added' : ''}"><span contenteditable="true" data-head="${ci}">${esc(c.name)}</span><button class="x" title="Delete column" data-del-col="${ci}">×</button></th>`).join('')}</tr></thead>
    <tbody>${shown.map((r, ri) => `<tr class="${r.id === null ? 'added' : ''}"><td class="rn"><button class="x" title="Delete row" data-del-row="${ri}">×</button></td>${r.cells.map((v, ci) => `<td contenteditable="true" data-cell="${ri},${ci}">${v === null || v === undefined ? '' : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${demo.rows.length > shown.length ? `<p class="muted">Editing the first ${shown.length} of ${demo.rows.length} rows.</p>` : ''}`;
}

function bindTables() {
  $('#table-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    state.activeTable = b.dataset.tab; renderTables(); save();
  });
  $('#tables-panel').addEventListener('click', (e) => {
    const name = state.activeTable;
    const demo = state.demoTables[name];
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'demo') startDemo(name);
    else if (act === 'discard-demo') { delete state.demoTables[name]; renderTables(); save(); }
    else if (act === 'add-row') { demo.rows.push({ id: null, cells: demo.columns.map(() => null) }); renderTables(); save(); }
    else if (act === 'add-col') { demo.columns.push({ id: null, name: `new_column_${demo.columns.length + 1}` }); demo.rows.forEach((r) => r.cells.push(null)); renderTables(); save(); }
    else if (act === 'extract') extractChanges();
    else if (act === 'clear-diffs') { state.tableDiffs = []; renderTables(); save(); }
    else if (act === 'remove-table') {
      if (!confirm(`Remove table ${name}?`)) return;
      state.tables = state.tables.filter((t) => t.name !== name);
      delete state.demoTables[name];
      state.tableDiffs = state.tableDiffs.filter((d) => d.table !== name);
      state.activeTable = state.tables[0]?.name ?? null; renderAll();
    }
    const delRow = e.target.closest('[data-del-row]');
    if (delRow) { demo.rows.splice(Number(delRow.dataset.delRow), 1); renderTables(); save(); }
    const delCol = e.target.closest('[data-del-col]');
    if (delCol) { const ci = Number(delCol.dataset.delCol); demo.columns.splice(ci, 1); demo.rows.forEach((r) => r.cells.splice(ci, 1)); renderTables(); save(); }
  });
  $('#table-view').addEventListener('input', (e) => {
    const demo = state.demoTables[state.activeTable]; if (!demo) return;
    const el = e.target;
    if (el.dataset.cell) { const [ri, ci] = el.dataset.cell.split(',').map(Number); demo.rows[ri].cells[ci] = coerce(el.textContent); }
    if (el.dataset.head !== undefined) demo.columns[Number(el.dataset.head)].name = el.textContent.trim();
    save();
  });
  $('#table-view').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.isContentEditable) { e.preventDefault(); e.target.blur(); } });
}

// ---------------- conversation & clarification (process 2) ----------------
function context() {
  return { tables: state.tables, tableDiffs: state.tableDiffs, chatInstruction: state.chatInstruction, chatHistory: state.chatHistory };
}

async function send() {
  if (!state.tables.length) return alert('Load or upload at least one table first.');
  state.chatInstruction = $('#chat-instruction').value.trim();
  if (!state.chatInstruction && !state.tableDiffs.length) return alert('Write a request or demonstrate an edit first.');
  await runClarify();
}

// model_1 generate~ -> questions_1 ; when there are none, continue with process 3
async function runClarify() {
  busy.chat = 'Checking whether anything is ambiguous…'; renderChat();
  try {
    const { questions } = await api('clarify', context());
    state.questions = questions; state.answers = {};
    busy.chat = ''; renderChat(); save();
    if (!questions.length) await runGenerate();
  } catch (e) { busy.chat = ''; renderChat(); alert('Clarification failed: ' + e.message); }
}

// human specify -> answers_1 ; tool_1 compose -> chat_history_1 ; loop to model_1
async function submitAnswers() {
  const answers = state.questions.map((q) => ({ id: q.id, question: q.question, answer: state.answers[q.id] ?? '' }));
  try {
    const { chatHistory } = await api('compose', { chatHistory: state.chatHistory, answers });
    state.chatHistory = chatHistory; state.questions = []; state.answers = {};
    renderChat(); save();
    await runClarify();
  } catch (e) { alert('Could not record answers: ' + e.message); }
}

function renderChat() {
  const h = state.chatHistory;
  $('#chat-history').innerHTML = h.length
    ? h.map((m) => `<div class="msg ${m.role} ${m.kind ?? ''}"><span class="who">${m.role === 'user' ? 'You' : 'Assistant'}</span>${md(m.text)}</div>`).join('')
    : '<p class="empty">Tell the assistant what the output table should look like. You can also demonstrate edits on a copy of a table first.</p>';
  $('#chat-history').scrollTop = 1e9;
  const qs = state.questions;
  $('#questions').innerHTML = qs.length ? `<div class="q-head">The assistant needs a few details</div>${qs.map((q) => `
    <div class="q-card" data-q="${q.id}"><div class="q-text">${esc(q.question)}</div>
      <div class="q-options">${q.options.map((o) => `<button type="button" class="opt ${state.answers[q.id] === o ? 'on' : ''}" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}</div>
      ${q.allowFreeText ? `<input class="q-free" placeholder="Other answer…" value="${q.options.includes(state.answers[q.id]) ? '' : esc(state.answers[q.id] ?? '')}" />` : ''}
    </div>`).join('')}
    <div class="row"><button type="button" class="btn primary" data-act="answer">Submit answers</button></div>` : '';
  const ins = $('#chat-instruction');
  if (document.activeElement !== ins) ins.value = state.chatInstruction;
  $('#chat-status').innerHTML = busy.chat ? `<span class="spinner"></span>${esc(busy.chat)}` : '';
  const dis = !!busy.chat || !!busy.script;
  $('#send').disabled = dis; $('#generate-now').disabled = dis;
}

function bindChat() {
  $('#chat-form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('#chat-instruction').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });
  $('#chat-instruction').addEventListener('input', (e) => { state.chatInstruction = e.target.value; save(); });
  $('#generate-now').addEventListener('click', () => {
    if (!state.tables.length) return alert('Load or upload at least one table first.');
    state.chatInstruction = $('#chat-instruction').value.trim();
    state.questions = []; runGenerate();
  });
  $('#questions').addEventListener('click', (e) => {
    const card = e.target.closest('[data-q]');
    const opt = e.target.closest('[data-opt]');
    if (card && opt) { state.answers[card.dataset.q] = opt.dataset.opt; renderChat(); save(); }
    if (e.target.closest('[data-act="answer"]')) submitAnswers();
  });
  $('#questions').addEventListener('input', (e) => {
    const card = e.target.closest('[data-q]');
    if (card && e.target.classList.contains('q-free')) {
      state.answers[card.dataset.q] = e.target.value;
      card.querySelectorAll('.opt').forEach((b) => b.classList.remove('on'));
      save();
    }
  });
}

// ---------------- script synthesis (process 3) and repair (process 4) ----------------
const STAGES = [['intent', 'Understanding intent'], ['plan', 'Planning steps'], ['script', 'Writing script'], ['check', 'Checking syntax'], ['explain', 'Explaining']];
let stage = null;

async function runGenerate() {
  busy.script = 'Generating…'; stage = 'intent'; renderScript(); renderChat();
  try {
    const { intent } = await api('intent', context());                                   // model_1 generate~
    state.intent = intent; stage = 'plan'; renderScript();
    const { plan } = await api('plan', { tables: state.tables, intent });                // model_2 decompose~
    state.plan = plan; stage = 'script'; renderScript();
    const { script } = await api('script', { tables: state.tables, plan });              // model_2 translate~
    stage = 'check'; renderScript();
    const version = await checkAndRepair(script, 'generated');                           // tool_2 evaluate (+ process 4)
    stage = 'explain'; renderScript();
    const { explanation } = await api('explain', { script: version.script });           // tool_3 translate
    version.explanation = explanation;
    pushVersion(version);
    // the request is settled: move it into the conversation
    if (state.chatInstruction) state.chatHistory.push({ role: 'user', text: state.chatInstruction });
    state.chatHistory.push({ role: 'assistant', kind: 'intent', text: `I will: ${intent}` });
    state.chatInstruction = ''; $('#chat-instruction').value = '';
  } catch (e) { alert('Script generation failed: ' + e.message); }
  busy.script = ''; stage = null; renderAll();
}

// process 4 loop: [tool_2 evaluate] -> while errors: [model_2 modify]~ -> [tool_2 evaluate]
async function checkAndRepair(script, source) {
  let { syntaxCheck } = await api('check', { tables: state.tables, script });
  let repairs = 0;
  const history = [];
  while (!syntaxCheck.ok && repairs < MAX_REPAIRS) {
    repairs++;
    history.push({ script, syntaxCheck });
    busy.script = `Repairing syntax errors (attempt ${repairs} of ${MAX_REPAIRS})…`; renderScript();
    ({ script } = await api('repair', { tables: state.tables, script, syntaxCheck }));
    ({ syntaxCheck } = await api('check', { tables: state.tables, script }));
  }
  return { script, source: repairs ? `${source}, repaired ×${repairs}` : source, syntaxCheck, repairs: history, explanation: [] };
}

function pushVersion(v) {
  state.scriptVersions = state.scriptVersions.slice(0, state.current + 1).concat([v]);
  state.current = state.scriptVersions.length - 1;
  state.explanationDraft = null;
  state.feedback = '';
}

// ---------------- refinement through explanation / feedback (processes 5 and 6) ----------------
async function revise(mode) {
  const v = cur(); if (!v) return;
  const explanation = mode === 'explanation' ? state.explanationDraft : v.explanation;
  if (mode === 'feedback' && !state.feedback.trim()) return alert('Write some feedback first.');
  if (mode === 'explanation' && !explanation?.length) return alert('The explanation is empty.');
  busy.script = mode === 'feedback' ? 'Revising the script from your feedback…' : 'Rewriting the script to match your edited explanation…';
  renderScript(); renderChat();
  try {
    const { script } = await api('revise', { mode, tables: state.tables, script: v.script, explanation, feedback: state.feedback }); // model_3 modify~
    const { explanation: next } = await api('explain', { script });                                                                   // tool_3 translate
    const note = mode === 'feedback' ? `feedback: “${state.feedback.trim()}”` : 'edited explanation';
    pushVersion({ script, source: note, syntaxCheck: null, explanation: next });
  } catch (e) { alert('Revision failed: ' + e.message); }
  busy.script = ''; renderAll();
}

function highlight(line) {
  return esc(line)
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="tk-str">$1</span>')
    .replace(/^(\s*)([A-Za-z_]\w*)(\s*=\s*)([A-Za-z_]\w*)\(/, '$1<span class="tk-out">$2</span>$3<span class="tk-op">$4</span>(')
    .replace(/(?<![#\w.])(\d+(\.\d+)?)\b(?![^<]*>)(?!;)/g, '<span class="tk-num">$1</span>');
}

function renderScript() {
  const v = cur();
  $('#versions').innerHTML = state.scriptVersions.length > 1
    ? `<label class="muted">Version <select id="version-select">${state.scriptVersions.map((s, i) => `<option value="${i}" ${i === state.current ? 'selected' : ''}>script_${i + 1} — ${esc(s.source)}</option>`).join('')}</select></label>`
    : '';
  const pipe = $('#pipeline');
  if (busy.script || stage) {
    const idx = STAGES.findIndex(([k]) => k === stage);
    pipe.innerHTML = `<ol class="stages">${STAGES.map(([k, label], i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${label}</li>`).join('')}</ol><p class="status"><span class="spinner"></span>${esc(busy.script)}</p>`;
  } else pipe.innerHTML = '';

  const body = $('#script-body');
  const intentHtml = state.intent ? `<div class="block"><h3>Intent</h3><p>${esc(state.intent)}</p></div>` : '';
  const planHtml = state.plan ? `<details class="block"><summary><h3>Plan (${state.plan.steps.length} steps)</h3></summary><ol>${state.plan.steps.map((s) => `<li>${esc(s.goal)} <span class="muted">${esc(s.operation)}: ${esc(s.inputs.join(', '))} → ${esc(s.output)}</span></li>`).join('')}</ol></details>` : '';
  if (!v) {
    body.innerHTML = intentHtml + planHtml + (busy.script ? '' : '<p class="empty">The generated script, its syntax check and a step-by-step explanation appear here.</p>');
    return;
  }
  const errsByLine = {};
  (v.syntaxCheck?.errors ?? []).forEach((e) => (errsByLine[e.line] ??= []).push(e.message));
  const sc = v.syntaxCheck;
  const scHtml = !sc
    ? '<span class="badge warn" title="This version was produced by a revision and has not been through the syntax check">not syntax-checked</span>'
    : sc.ok ? `<span class="badge ok">syntax ok · ${sc.steps} steps</span>` : `<span class="badge err">${sc.errors.length} syntax error(s)${v.repairs?.length ? ` after ${v.repairs.length} repair attempts` : ''}</span>`;
  const repairsHtml = v.repairs?.length ? `<details class="repairs"><summary>Repair history (${v.repairs.length})</summary>${v.repairs.map((r, i) => `<div class="repair"><b>Attempt ${i + 1}</b> fixed:<ul>${r.syntaxCheck.errors.map((e) => `<li>line ${e.line}: ${esc(e.message)}</li>`).join('')}</ul><pre class="code small">${esc(r.script)}</pre></div>`).join('')}</details>` : '';
  const codeHtml = `<pre class="code">${v.script.split('\n').map((l, i) => `<div class="ln ${errsByLine[i + 1] ? 'has-err' : ''}"><span class="lnum">${i + 1}</span><span>${highlight(l)}</span>${errsByLine[i + 1] ? `<div class="err-msg">${errsByLine[i + 1].map(esc).join('<br>')}</div>` : ''}</div>`).join('')}</pre>`;

  const draft = state.explanationDraft;
  const ex = draft ?? v.explanation;
  const exHtml = `<div class="block"><h3>What the script does <span class="muted">— edit any step, then apply</span></h3>
    <ol class="explanation">${ex.map((e, i) => `<li class="${e.edited ? 'edited' : ''}"><div class="ex-text" contenteditable="true" data-ex="${i}">${draft ? esc(String(e.text).replace(/\*\*/g, '')) : md(e.text)}</div><button class="x" data-ex-del="${i}" title="Remove step">×</button></li>`).join('')}</ol>
    <div class="row"><button class="btn ghost" data-act="ex-add">+ step</button>
      ${draft ? '<button class="btn ghost" data-act="ex-cancel">Discard edits</button><button class="btn primary" data-act="ex-apply">Apply explanation edits</button>' : ''}</div></div>`;
  const fbHtml = `<div class="block"><h3>Feedback</h3><textarea id="feedback" rows="2" placeholder="e.g. “Also drop customers without a country” or “sort by revenue instead”">${esc(state.feedback)}</textarea>
    <div class="row"><button class="btn" data-act="feedback">Revise with feedback</button></div></div>`;
  const runHtml = `<div class="row run-row"><button class="btn primary big" data-act="run" ${busy.run ? 'disabled' : ''}>▶ Run script</button></div>`;
  body.innerHTML = intentHtml + planHtml + `<div class="block"><h3>Script <span class="muted">script_${state.current + 1} · ${esc(v.source)}</span> ${scHtml}</h3>${codeHtml}${repairsHtml}</div>` + exHtml + fbHtml + runHtml;
  body.querySelectorAll('button').forEach((b) => { if (busy.script) b.disabled = true; });
}

function ensureDraft() {
  if (!state.explanationDraft) state.explanationDraft = cur().explanation.map((e) => ({ ...e, text: String(e.text).replace(/\*\*/g, ''), edited: false }));
}

function bindScript() {
  $('#script-panel').addEventListener('change', (e) => {
    if (e.target.id === 'version-select') { state.current = Number(e.target.value); state.explanationDraft = null; renderScript(); save(); }
  });
  $('#script-panel').addEventListener('input', (e) => {
    if (e.target.id === 'feedback') { state.feedback = e.target.value; save(); return; }
    const i = e.target.dataset?.ex;
    if (i !== undefined) {
      const fresh = !state.explanationDraft;
      ensureDraft();
      state.explanationDraft[Number(i)].text = e.target.textContent;
      state.explanationDraft[Number(i)].edited = true;
      e.target.parentElement.classList.add('edited');
      if (fresh) { // show apply/discard buttons without losing the caret
        const row = e.target.closest('.block').querySelector('.row');
        row.insertAdjacentHTML('beforeend', '<button class="btn ghost" data-act="ex-cancel">Discard edits</button><button class="btn primary" data-act="ex-apply">Apply explanation edits</button>');
      }
      save();
    }
  });
  $('#script-panel').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const del = e.target.closest('[data-ex-del]');
    if (del) { ensureDraft(); state.explanationDraft.splice(Number(del.dataset.exDel), 1); renderScript(); save(); }
    if (act === 'ex-add') { ensureDraft(); state.explanationDraft.push({ line: null, out: null, text: 'Describe the new step…', edited: true }); renderScript(); save(); }
    if (act === 'ex-cancel') { state.explanationDraft = null; renderScript(); save(); }
    if (act === 'ex-apply') revise('explanation');
    if (act === 'feedback') revise('feedback');
    if (act === 'run') runScript();
  });
}

// ---------------- execution & provenance (process 7) ----------------
async function runScript() {
  const v = cur(); if (!v) return;
  state.runError = null; state.resultTables = []; state.provenance = null; state.tableNode = null; state.pythonCode = '';
  busy.run = 'Translating the script to Python…'; renderRun(); renderScript();
  try {
    const { pythonCode } = await api('python', { tables: state.tables, script: v.script });            // model_2 translate~
    state.pythonCode = pythonCode; busy.run = 'Executing…'; renderRun();
    const res = await api('execute', { tables: state.tables, script: v.script, pythonCode });           // tool_4 execute
    state.resultTables = res.resultTables;
    if (!res.ok) state.runError = res.error;
    const { provenance } = await api('provenance', { tables: state.tables, script: v.script, resultTables: res.resultTables }); // tool_5 extract
    state.provenance = provenance;
    const outs = provenance.nodes.filter((n) => n.kind === 'output' && state.resultTables.some((t) => t.name === n.id));
    if (outs.length) state.tableNode = outs[outs.length - 1].id;
  } catch (e) { state.runError = e.message; }
  busy.run = ''; renderRun(); renderScript(); save();
}

// tool_5 select: table_node_1 -> selected_table_1
function selectTable(nodeId) {
  return state.resultTables.find((t) => t.name === nodeId) ?? state.tables.find((t) => t.name === nodeId) ?? null;
}

function layout(prov) {
  const depth = {};
  const incoming = {};
  prov.edges.forEach((e) => (incoming[e.to] ??= []).push(e.from));
  const d = (id, seen = new Set()) => {
    if (depth[id] !== undefined) return depth[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    return (depth[id] = incoming[id] ? 1 + Math.max(...incoming[id].map((p) => d(p, seen))) : 0);
  };
  prov.nodes.forEach((n) => d(n.id));
  const layers = {};
  prov.nodes.forEach((n) => (layers[depth[n.id]] ??= []).push(n));
  const W = 150, H = 46, GX = 70, GY = 22;
  const pos = {};
  Object.entries(layers).forEach(([l, ns]) => ns.forEach((n, i) => (pos[n.id] = { x: 10 + Number(l) * (W + GX), y: 10 + i * (H + GY) })));
  const width = 20 + (Math.max(0, ...Object.keys(layers).map(Number)) + 1) * (W + GX);
  const height = 20 + Math.max(1, ...Object.values(layers).map((ns) => ns.length)) * (H + GY);
  return { pos, W, H, width, height };
}

function renderRun() {
  $('#run-status').innerHTML = busy.run ? `<span class="spinner"></span>${esc(busy.run)}` : state.runError ? '<span class="badge err">execution error</span>' : state.resultTables.length ? `<span class="badge ok">${state.resultTables.length} tables produced</span>` : '';
  $('#python-code').textContent = state.pythonCode || '(not translated yet)';
  const prov = state.provenance;
  const box = $('#provenance');
  if (!prov) {
    box.innerHTML = '<p class="empty">Run a script to see how each result table was derived. Click a table to inspect it.</p>';
  } else {
    const { pos, W, H, width, height } = layout(prov);
    const edges = prov.edges.map((e) => {
      const a = pos[e.from], b = pos[e.to];
      const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = (x1 + x2) / 2;
      return `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" class="edge" marker-end="url(#arrow)"/><text x="${mx}" y="${(y1 + y2) / 2 - 4}" class="edge-label">${esc(e.op)}</text>`;
    }).join('');
    const nodes = prov.nodes.map((n) => {
      const p = pos[n.id];
      const t = selectTable(n.id);
      const rows = t ? `${t.totalRows ?? t.rows.length} rows` : 'not produced';
      return `<g class="node ${n.kind} ${state.tableNode === n.id ? 'selected' : ''} ${t ? '' : 'missing'}" data-node="${esc(n.id)}" transform="translate(${p.x},${p.y})">
        <rect width="${W}" height="${H}" rx="8"/><text x="10" y="19" class="node-name">${esc(n.id.length > 19 ? n.id.slice(0, 18) + '…' : n.id)}</text>
        <text x="10" y="36" class="node-meta">${n.kind}${n.line ? ` · line ${n.line}` : ''} · ${rows}</text><title>${esc(n.id)}</title></g>`;
    }).join('');
    box.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${edges}${nodes}</svg>`;
  }
  const sel = $('#selected-table');
  const t = state.tableNode ? selectTable(state.tableNode) : null;
  sel.innerHTML = (state.runError ? `<div class="error"><b>Execution error</b><pre>${esc(state.runError)}</pre></div>` : '')
    + (t ? `<h3>${esc(t.name)} <span class="muted">${t.totalRows ?? t.rows.length} rows × ${t.columns.length} columns</span></h3>${gridHtml(t.columns, t.rows, true)}${state.resultTables.includes(t) ? `<button class="btn ghost" data-act="download">Download CSV</button>` : ''}` : (prov ? '<p class="empty">Click a table in the graph.</p>' : ''));
}

function toCsv(t) {
  const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [t.columns.map(cell).join(','), ...t.rows.map((r) => r.map(cell).join(','))].join('\n');
}

function bindRun() {
  $('#provenance').addEventListener('click', (e) => {
    const n = e.target.closest('[data-node]'); if (!n) return;
    state.tableNode = n.dataset.node; renderRun(); save();                                 // human select -> table_node_1
  });
  $('#selected-table').addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="download"]')) return;
    const t = selectTable(state.tableNode);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(t)], { type: 'text/csv' }));
    a.download = `${t.name}.csv`; a.click();
  });
}

// ---------------- header ----------------
function bindHeader() {
  $('#load-samples').addEventListener('click', () => {
    const fresh = SAMPLE_TABLES.filter((s) => !state.tables.some((t) => t.name === s.name)).map((s) => structuredClone(s));
    if (!fresh.length) return;
    addTables(fresh);
  });
  $('#csv-input').addEventListener('change', async (e) => {
    const list = [];
    for (const f of e.target.files) {
      const { columns, rows } = parseCsv(await f.text());
      if (!columns.length) continue;
      list.push({ name: tableName(f.name), columns, rows });
    }
    e.target.value = '';
    if (list.length) addTables(list);
  });
  $('#reset').addEventListener('click', () => {
    if (!confirm('Clear all tables, conversation and scripts?')) return;
    state = blank(); renderAll();
  });
}

bindHeader(); bindTables(); bindChat(); bindScript(); bindRun();
renderAll();
