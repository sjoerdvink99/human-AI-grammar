// Wires the design's processes together in one application.
import { state, update, subscribe, clone } from './state.js';
import { tableFromCsv, safeName } from './csv.js';
import { postJson, postStream } from './api.js';
import { renderTable, DemoGrid, makeDemoTable } from './grid.js';
import { renderLog, askQuestions } from './chat.js';
import { renderSteps, renderPlan, highlightDsl, highlightPython, focusStep } from './script.js';
import { renderProvenance } from './results.js';
import { extractDiffs, composeHistory, describeDiff } from '../shared/diffs.js';
import { checkScript, explainScript } from '../shared/dsl.js';
import { selectTable } from '../shared/provenance.js';

const $ = (s) => document.querySelector(s);
const MAX_CLARIFY_ROUNDS = 3;

// tables_1 as sent to the backend (plain records, no UI metadata)
const tablesPayload = () => state.tables.map(({ name, columns, rows }) => ({ name, columns, rows }));

function say(entry) { update({ log: [...state.log, entry] }); }
function setBusy(msg) { update({ busy: msg }); }

// ================================================================ process 1: capture table demonstrations
async function loadTables(list) {
  const names = new Set();
  const tables = list.map((t) => {
    let n = t.name, k = 2;
    while (names.has(n)) n = `${t.name}_${k++}`;
    names.add(n);
    return { ...t, name: n };
  });
  update({
    tables, demo_tables: tables.map(makeDemoTable), events: [], table_diffs: [],
    activeTable: tables[0]?.name ?? null, script: '', explanation: null, explanation_draft: null, syntax_check: null,
    intent: '', plan: null, script_history: [], result_tables: [], provenance: null, table_node: null, selected_table: null, python_code: '',
    chat_history: [], chat_instruction: '', log: [{ role: 'system', text: `Loaded ${tables.length} table(s): ${tables.map((t) => t.name).join(', ')}. Switch to “Demonstrate” to show edits on a table, and/or describe what you want below.` }],
  });
}

async function loadSamples() {
  const files = ['orders', 'customers', 'products'];
  const list = await Promise.all(files.map(async (f) => tableFromCsv(f, await (await fetch(`/samples/${f}.csv`)).text())));
  await loadTables(list);
}

$('#upload').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  try {
    const list = await Promise.all(files.map(async (f) => tableFromCsv(safeName(f.name), await f.text())));
    await loadTables(list);
  } catch (err) { say({ kind: 'error', text: err.message }); }
  e.target.value = '';
});
$('#load-sample').addEventListener('click', loadSamples);

// [human modify] on demo tables → event → [tool_1 extract] → table_diffs_1
const demoGrid = new DemoGrid($('#grid'), (event) => {
  const events = [...state.events, { ...event, at: Date.now() }];
  update({ events, table_diffs: extractDiffs(state.tables, state.demo_tables, events) });
});
$('#demo-toolbar').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.act;
  if (!act) return;
  if (act === 'reset') {
    if (!confirm('Discard all demonstrated edits?')) return;
    update({ demo_tables: state.tables.map(makeDemoTable), events: [], table_diffs: [] });
    return;
  }
  demoGrid.act(act);
});
$('.mode-toggle').addEventListener('click', (e) => {
  const m = e.target.closest('button')?.dataset.mode;
  if (m) update({ mode: m });
});
$('#table-tabs').addEventListener('click', (e) => {
  const n = e.target.closest('button')?.dataset.table;
  if (n) update({ activeTable: n });
});

// ================================================================ processes 2 + 3: clarify, then synthesize
let composerMode = 'request';
$('.composer-mode').addEventListener('click', (e) => {
  const m = e.target.closest('button')?.dataset.cmode;
  if (!m || e.target.disabled) return;
  composerMode = m;
  update({ composerMode: m });
});

$('#composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.busy) return;
  const text = $('#chat-input').value.trim();
  if (!state.tables.length) { say({ kind: 'error', text: 'Upload or load tables first.' }); return; }
  if (composerMode === 'feedback' && state.script) {
    if (!text) return;
    $('#chat-input').value = '';
    await refineFromFeedback(text);
    return;
  }
  if (!text && !state.table_diffs.length) { say({ kind: 'error', text: 'Demonstrate some edits or type a request first.' }); return; }
  $('#chat-input').value = '';
  await newRequest(text);
});
$('#chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#composer').requestSubmit();
});

async function newRequest(text) {
  // a previous request becomes part of the running conversation
  const history = [...state.chat_history];
  if (state.chat_instruction) history.push({ role: 'user', kind: 'request', text: state.chat_instruction });
  update({ chat_instruction: text, chat_history: history });
  say({ role: 'user', text: text || '(demonstration only)', tag: state.table_diffs.length ? `request + ${state.table_diffs.length} demonstrated edit(s)` : 'request' });
  try {
    await clarifyLoop();
    await synthesize();
  } catch (err) {
    say({ kind: 'error', text: err.message });
  } finally { setBusy(null); }
}

// process 2: repeat [model_1 generate]~ → [human specify] → [tool_1 compose] until clear
async function clarifyLoop() {
  for (let round = 1; round <= MAX_CLARIFY_ROUNDS; round++) {
    setBusy('Analysing your intent…');
    const res = await postJson('/api/clarify', {
      tables: tablesPayload(), table_diffs: state.table_diffs, chat_instruction: state.chat_instruction, chat_history: state.chat_history,
    });
    setBusy(null);
    if (res.clear || !res.questions.length) {
      say({ kind: 'status', text: round === 1 ? 'Intent is clear.' : 'Thanks — intent is clear now.' });
      return;
    }
    update({ questions: res.questions });
    say({ role: 'system', text: res.questions.length > 1 ? 'A few things are unclear:' : 'One thing is unclear:', tag: 'analysis agent' });
    const answers = await askQuestions($('#chat-log'), res.questions); // [human specify] → answers_1
    update({ questions: [] });
    if (!answers) { say({ kind: 'status', text: 'Skipped clarification.' }); return; }
    // [tool_1 compose]: answers enter chat_history_1
    update({ chat_history: composeHistory(state.chat_history, answers) });
    say({ role: 'user', text: answers.map((a) => `${a.question}\n→ ${a.answer}`).join('\n\n'), tag: 'answers' });
  }
  say({ kind: 'status', text: `Stopped asking after ${MAX_CLARIFY_ROUNDS} rounds.` });
}

// shared handler for script-producing streams (processes 3, 4, 5, 6)
function onScriptEvent(ev) {
  switch (ev.type) {
    case 'status': setBusy(ev.message); say({ kind: 'status', text: ev.message }); break;
    case 'intent': update({ intent: ev.intent }); say({ role: 'system', tag: 'intent (analysis agent)', text: ev.intent }); break;
    case 'plan': update({ plan: ev.plan }); break;
    case 'script': {
      const entry = { script: ev.script, source: ev.source, at: new Date().toLocaleTimeString() };
      update({ script: ev.script, script_history: [...state.script_history, entry], explanation_draft: null });
      break;
    }
    case 'syntax_check': {
      update({ syntax_check: ev.syntax_check });
      if (!ev.syntax_check.ok) say({ kind: 'status', text: `Syntax check failed (${ev.syntax_check.errors.length} error(s)).` });
      else if (ev.attempt > 0) say({ kind: 'status', text: 'Syntax check passed after repair.' });
      break;
    }
    case 'explanation':
      update({ explanation: ev.explanation, explanation_draft: null });
      say({ role: 'system', tag: 'synthesis', text: ev.ok ? `Script ready with ${ev.explanation.steps.length} step(s). Review the steps on the right; edit them or describe corrections here, then run.` : 'The script still has syntax errors. See the DSL tab.' });
      if (ev.ok) { composerMode = 'feedback'; update({ composerMode: 'feedback' }); }
      break;
    default: break;
  }
}

async function synthesize() {
  setBusy('Synthesizing…');
  await postStream('/api/synthesize', {
    tables: tablesPayload(), table_diffs: state.table_diffs, chat_instruction: state.chat_instruction, chat_history: state.chat_history,
  }, onScriptEvent);
}

// ================================================================ process 5: refine through explanation edits
function onDraftChange(draft, focusIndex) {
  update({ explanation_draft: draft });
  if (focusIndex != null) focusStep($('#steps'), focusIndex);
}
$('#add-step').addEventListener('click', () => {
  const base = clone(state.explanation_draft || state.explanation);
  base.steps.push({ text: 'Describe the new step…', line: null, status: 'added' });
  onDraftChange(base, base.steps.length - 1);
});
$('#discard-edits').addEventListener('click', () => update({ explanation_draft: null }));
$('#apply-edits').addEventListener('click', async () => {
  const draft = state.explanation_draft; // explanation_2
  if (!draft || state.busy) return;
  // record deletions explicitly so the model sees them
  const kept = new Set(draft.steps.map((s) => s.line).filter(Boolean));
  const deleted = state.explanation.steps.filter((s) => s.line && !kept.has(s.line)).map((s) => s.text);
  say({ role: 'user', kind: 'feedback', tag: 'edited steps', text: draft.steps.map((s, i) => `${i + 1}. ${s.status !== 'original' ? `[${s.status}] ` : ''}${s.text}`).join('\n') + (deleted.length ? `\n\nDeleted: ${deleted.join(' | ')}` : '') });
  try {
    setBusy('Revising…');
    const explanation = { steps: [...draft.steps, ...deleted.map((t) => ({ text: t, line: null, status: 'deleted' }))] };
    await postStream('/api/revise', { mode: 'explanation', tables: tablesPayload(), script: state.script, explanation }, onScriptEvent);
  } catch (err) { say({ kind: 'error', text: err.message }); } finally { setBusy(null); }
});

// ================================================================ process 6: refine through chat feedback
async function refineFromFeedback(feedback) {
  say({ role: 'user', kind: 'feedback', tag: 'correction', text: feedback });
  try {
    setBusy('Revising…');
    await postStream('/api/revise', { mode: 'feedback', tables: tablesPayload(), script: state.script, explanation: state.explanation, feedback }, onScriptEvent);
  } catch (err) { say({ kind: 'error', text: err.message }); } finally { setBusy(null); }
}

// ================================================================ process 4 on demand (retry repair)
$('#retry-fix').addEventListener('click', async () => {
  try {
    setBusy('Repairing…');
    await postStream('/api/repair', { tables: tablesPayload(), script: state.script }, onScriptEvent);
  } catch (err) { say({ kind: 'error', text: err.message }); } finally { setBusy(null); }
});

// script version history (earlier rounds stay available)
$('#history').addEventListener('change', (e) => {
  const entry = state.script_history[+e.target.value];
  if (!entry || entry.script === state.script) return;
  update({ script: entry.script, syntax_check: checkScript(entry.script, state.tables), explanation: explainScript(entry.script), explanation_draft: null });
  say({ kind: 'status', text: `Reverted to script version ${+e.target.value + 1}.` });
});

// ================================================================ process 7: execute and inspect provenance
$('#run').addEventListener('click', async () => {
  if (state.busy || !state.script) return;
  update({ python_code: '', result_tables: [], provenance: null, table_node: null, selected_table: null });
  switchLeft('results');
  $('#run-status').innerHTML = '';
  try {
    setBusy('Running…');
    await postStream('/api/run', { tables: tablesPayload(), script: state.script }, (ev) => {
      if (ev.type === 'status') setBusy(ev.message);
      if (ev.type === 'python_code') update({ python_code: ev.python_code });
      if (ev.type === 'result_tables') {
        update({ result_tables: ev.result_tables });
        $('#run-status').innerHTML = ev.ok ? `<span>Executed. ${ev.result_tables.filter((t) => t.op !== 'load').length} table version(s) produced.</span>`
          : `<span class="err">Execution error: ${ev.error}</span>`;
        say({ role: 'system', tag: 'execution', text: ev.ok ? 'Script executed. See Results & provenance.' : `Execution failed: ${ev.error}` });
      }
      if (ev.type === 'provenance') {
        const provenance = ev.provenance; // tool_5 extract → provenance_1
        update({ provenance });
        const final = provenance.nodes.filter((n) => n.isFinal && !n.isInput).pop();
        if (final) selectNode(final.id);
      }
    });
  } catch (err) {
    $('#run-status').innerHTML = `<span class="err">${err.message}</span>`;
    say({ kind: 'error', text: err.message });
  } finally { setBusy(null); }
});

// [human select] → table_node_1 → [tool_5 select] → selected_table_1
function selectNode(id) {
  update({ table_node: id, selected_table: selectTable(state.result_tables, id) });
}

// ================================================================ rendering
function switchLeft(tab) {
  document.querySelectorAll('#left-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('[data-body]').forEach((b) => (b.hidden = b.dataset.body !== tab));
}
$('#left-tabs').addEventListener('click', (e) => { const t = e.target.closest('button')?.dataset.tab; if (t) switchLeft(t); });
$('#script-tabs').addEventListener('click', (e) => {
  const t = e.target.closest('button')?.dataset.stab;
  if (!t) return;
  document.querySelectorAll('#script-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.stab === t));
  document.querySelectorAll('[data-sbody]').forEach((b) => (b.hidden = b.dataset.sbody !== t));
});

let last = {};
subscribe((s) => {
  // busy indicator
  $('#busy').hidden = !s.busy;
  $('#busy-text').textContent = s.busy || '';
  $('#send').disabled = !!s.busy;

  // tables
  if (last.tables !== s.tables || last.activeTable !== s.activeTable || last.events !== s.events) {
    const edited = new Set(s.table_diffs.map((d) => d.table));
    $('#table-tabs').innerHTML = s.tables.map((t) => `<button data-table="${t.name}" class="${t.name === s.activeTable ? 'active' : ''}">${t.name}${edited.has(t.name) ? '<span class="dot" title="has demonstrated edits"></span>' : ''}</button>`).join('');
  }
  if (last.tables !== s.tables || last.activeTable !== s.activeTable || last.mode !== s.mode || last.demo_tables !== s.demo_tables) {
    document.querySelectorAll('.mode-toggle button').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.mode));
    $('#demo-toolbar').hidden = s.mode !== 'demo';
    if (s.mode === 'demo') demoGrid.show(s.demo_tables.find((t) => t.name === s.activeTable));
    else {
      demoGrid.active = false;
      renderTable($('#grid'), s.tables.find((t) => t.name === s.activeTable));
    }
  }
  if (last.table_diffs !== s.table_diffs) {
    $('#diff-count').textContent = s.table_diffs.length;
    $('#diff-list').innerHTML = s.table_diffs.map((d) => `<li>${describeDiff(d).replace(/</g, '&lt;')}</li>`).join('') || '<span class="muted">No edits yet. Switch to “Demonstrate” and edit a table.</span>';
    $('#demo-included').textContent = s.table_diffs.length ? `+ ${s.table_diffs.length} demonstrated edit(s) will be included` : '';
  }

  // chat
  if (last.log !== s.log) renderLog($('#chat-log'), s.log);
  const fb = document.querySelector('[data-cmode=feedback]');
  fb.disabled = !s.script;
  const mode = s.script ? s.composerMode : 'request';
  composerMode = mode;
  document.querySelectorAll('.composer-mode button').forEach((b) => b.classList.toggle('active', b.dataset.cmode === mode));
  $('#chat-input').placeholder = mode === 'feedback'
    ? 'Describe a correction to the current script, e.g. “only keep orders from 2024”.'
    : 'Describe what you want, e.g. “Join orders with customers and total the amount per country”. Your demonstration is included automatically.';

  // script
  const errorLines = new Set((s.syntax_check?.errors || []).map((e) => e.line));
  if (last.explanation !== s.explanation || last.explanation_draft !== s.explanation_draft || last.syntax_check !== s.syntax_check) {
    renderSteps($('#steps'), s.explanation, s.explanation_draft, errorLines, onDraftChange);
  }
  const hasDraft = !!s.explanation_draft;
  $('#apply-edits').disabled = !hasDraft || !!s.busy;
  $('#discard-edits').disabled = !hasDraft;
  $('#add-step').disabled = !s.explanation;
  if (last.script !== s.script || last.syntax_check !== s.syntax_check) {
    $('#dsl').innerHTML = s.script ? highlightDsl(s.script, errorLines) : '<span class="muted">No script yet.</span>';
    $('#syntax-errors').innerHTML = (s.syntax_check?.errors || []).map((e) => `<div>line ${e.line}: ${e.message.replace(/</g, '&lt;')}</div>`).join('');
    $('#retry-fix').hidden = !s.syntax_check || s.syntax_check.ok;
    const b = $('#syntax-badge');
    b.textContent = !s.syntax_check ? '' : s.syntax_check.ok ? 'syntax ok' : `${s.syntax_check.errors.length} syntax error(s)`;
    b.className = `badge ${s.syntax_check ? (s.syntax_check.ok ? 'ok' : 'bad') : ''}`;
    b.hidden = !s.syntax_check;
  }
  $('#run').disabled = !s.script || !s.syntax_check?.ok || !!s.busy || hasDraft;
  if (last.script_history !== s.script_history || last.script !== s.script) {
    const idx = s.script_history.map((h) => h.script).lastIndexOf(s.script);
    $('#history').innerHTML = s.script_history.length
      ? s.script_history.map((h, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>v${i + 1} · ${h.source} · ${h.at}</option>`).join('')
      : '<option>no versions</option>';
  }
  if (last.intent !== s.intent) $('#intent').textContent = s.intent || '—';
  if (last.plan !== s.plan) renderPlan($('#plan'), s.plan);

  // results
  if (last.provenance !== s.provenance || last.table_node !== s.table_node) {
    renderProvenance($('#provenance'), s.provenance, s.table_node, selectNode);
    const badge = $('#results-badge');
    badge.hidden = !s.provenance;
    badge.textContent = s.provenance ? s.provenance.nodes.length : '';
  }
  if (last.selected_table !== s.selected_table) {
    const t = s.selected_table;
    $('#selected-title').innerHTML = t ? `Selected table: <code>${t.name} v${t.version}</code> <span class="muted">— ${t.op}${t.detail ? `: ${t.detail.replace(/</g, '&lt;')}` : ''}</span>` : 'Selected table';
    renderTable($('#selected-table'), t);
  }
  if (last.python_code !== s.python_code) $('#python-code').innerHTML = highlightPython(s.python_code) || '';

  last = { ...s };
});

loadSamples();
