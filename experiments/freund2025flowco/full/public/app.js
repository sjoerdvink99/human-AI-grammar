import { esc, api, toast, highlightPython, md, valueTable } from './util.js';
import { GraphEditor, nodeStatus } from './graph.js';

const $ = s => document.querySelector(s);
const KIND_COLOR = { load: '#1c7ed6', transform: '#7048e8', analyze: '#0ca678', plot: '#f76707' };

let S = null;               // server state
let selectedId = null;
let tab = 'spec';
let dirty = false;          // unsaved inspector edits (node_requirements / node_codes being modified)
let editingCode = false;
let chatMode = 'ask';

// ---------------- state sync ----------------
async function refresh() {
  S = await api('GET', '/api/state');
  renderHeader();
  editor.setGraph(S.graph);
  renderDataset();
  renderInspector();
  renderChat();
}
let refreshTimer;
const scheduleRefresh = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 120); };

function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', scheduleRefresh);
  es.addEventListener('log', e => appendLog(JSON.parse(e.data)));
  es.onerror = () => { es.close(); setTimeout(connectEvents, 2000); };
}

function appendLog(entry) {
  const el = $('#log');
  const div = document.createElement('div');
  div.className = entry.level;
  div.innerHTML = `<span class="t">${new Date(entry.t).toLocaleTimeString()}</span>${esc(entry.message)}`;
  el.appendChild(div);
  el.scrollTop = el.scrollHeight;
}

/** Run a server action; errors become toasts. */
async function act(method, url, body, okMsg) {
  try {
    const r = await api(method, url, body);
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) { toast(e.message, true); throw e; }
  finally { scheduleRefresh(); }
}

// ---------------- header / dataset ----------------
function renderHeader() {
  $('#graph-version').textContent = `graph_${S.graphVersion}`;
  $('#busy').classList.toggle('hidden', !S.busy);
  $('#busy-text').textContent = S.busy ? `${S.busy}…` : '';
  document.querySelectorAll('[data-busy-lock]').forEach(b => (b.disabled = !!S.busy));
  $('#build-btn').disabled = $('#run-btn').disabled = !!S.busy;
  $('#dataset-name').textContent = S.dataset ? `Dataset: ${S.dataset.name} (${S.dataset.profile?.shape?.join(' × ')})` : 'No dataset loaded';
  const needsBuild = S.graph.nodes.some(n => !n.code || (n.stale && n.requirement));
  $('#build-btn').classList.toggle('attention', needsBuild && S.graph.nodes.length > 0 && !S.busy);
}

function renderDataset() {
  const p = S.dataset?.profile;
  $('#dataset-preview').innerHTML = p ? valueTable(p) : '<span class="muted">No dataset.</span>';
}

$('#file-input').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  await act('POST', '/api/dataset', { name: f.name, content: await f.text() }, 'Dataset loaded');
  $('#dataset-panel').open = true;
  e.target.value = '';
});
$('#sample-btn').addEventListener('click', async () => {
  await act('POST', '/api/dataset/sample', null, 'Sample dataset loaded');
  $('#dataset-panel').open = true;
});
$('#build-btn').addEventListener('click', () => act('POST', '/api/build', null, 'Build finished').catch(() => {}));
$('#run-btn').addEventListener('click', () => act('POST', '/api/run', null, 'Run finished').catch(() => {}));
$('#reset-btn').addEventListener('click', async () => {
  if (!confirm('Start a new project? The current graph, dataset and chat are discarded.')) return;
  selectedId = null; $('#log').innerHTML = '';
  await act('POST', '/api/reset');
});

// ---------------- graph editor (process 1) ----------------
const editor = new GraphEditor($('#graph'), {
  onChange: graph => api('PUT', '/api/graph', graph).catch(e => { toast(e.message, true); scheduleRefresh(); }),
  onSelect: id => { if (id !== selectedId) { selectedId = id; dirty = false; editingCode = false; renderInspector(); } },
});
document.querySelectorAll('.add-node').forEach(b => b.addEventListener('click', () => {
  if (!S.dataset) toast('Tip: load a dataset first so the model knows your columns.');
  const ids = new Set(editor.graph.nodes.map(n => n.id));
  let i = 1; while (ids.has(`n${i}`)) i++;
  editor.addNode(`n${i}`, b.dataset.kind);
}));
$('#delete-btn').addEventListener('click', () => editor.deleteSelected());
$('#layout-btn').addEventListener('click', () => editor.autoLayout());

// ---------------- inspector ----------------
const node = () => S?.graph.nodes.find(n => n.id === selectedId);

function renderInspector() {
  const n = node();
  $('#inspector-empty').classList.toggle('hidden', !!n);
  $('#inspector-body').classList.toggle('hidden', !n);
  if (!n) return;
  if (dirty && tab === 'spec') return; // never clobber unsaved edits
  const failing = n.checks.filter(c => c.passed === false).length;
  const checksRun = n.checks.filter(c => c.passed !== undefined).length;
  const testsFail = n.tests.filter(t => t.passed === false).length;
  const testsRun = n.tests.filter(t => t.passed !== undefined).length;
  const isPlot = n.kind === 'plot' || n.result?.summary?.type === 'Figure';
  if (tab === 'visual' && !isPlot) tab = 'spec';
  const count = (total, run, fail) => total ? `<span class="count ${run ? (fail ? 'bad' : 'good') : ''}">${run ? (fail ? `${fail}✗` : `${run}✓`) : total}</span>` : '';
  const st = nodeStatus(n);
  $('#inspector-body').innerHTML = `
    <div class="insp-head">
      <span class="kind-badge" style="background:${KIND_COLOR[n.kind]}">${n.kind}</span>
      <input id="label-input" value="${esc(n.label)}" title="Step label" />
      <span title="${st.title}" style="width:10px;height:10px;border-radius:50%;background:${st.color};display:inline-block"></span>
    </div>
    <div class="tabs">
      <button data-tab="spec">Spec &amp; code</button>
      <button data-tab="output">Output</button>
      <button data-tab="checks">Checks ${count(n.checks.length, checksRun, failing)}</button>
      <button data-tab="tests">Tests ${count(n.tests.length, testsRun, testsFail)}</button>
      ${isPlot ? '<button data-tab="visual">Plot check</button>' : ''}
    </div>
    <div class="tab-body" id="tab-body"></div>`;
  $('#inspector-body').querySelectorAll('.tabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tab);
    b.addEventListener('click', () => { if (dirty && !confirm('Discard unsaved edits?')) return; dirty = false; tab = b.dataset.tab; renderInspector(); });
  });
  $('#label-input').addEventListener('change', e => editor.rename(n.id, e.target.value.trim()));
  ({ spec: renderSpec, output: renderOutput, checks: renderChecks, tests: renderTests, visual: renderVisual })[tab](n, $('#tab-body'));
}

// --- Spec & code: process 6 [human modify] + propagate ---
function renderSpec(n, el) {
  const ot = n.outputType;
  const err = n.result?.status === 'error' ? n.result : null;
  el.innerHTML = `
    ${n.stale && n.requirement ? `<div class="stale-box">This step changed${n.changeNote ? `: ${esc(n.changeNote)}` : ''}. <b>Build &amp; run</b> updates its requirement and code.</div>` : ''}
    ${!n.requirement ? '<div class="info-box" style="margin-bottom:12px">Not built yet. Click <b>Build &amp; run</b> to have the model write a requirement, output type and code for each step. You may also write a requirement yourself first.</div>' : ''}
    <div class="field">
      <label>Requirement <span class="muted">— what this step must do</span></label>
      <textarea id="req-input" rows="5" placeholder="e.g. Drop rows with missing units, compute revenue = units × unit_price × (1 − discount)">${esc(n.requirement)}</textarea>
    </div>
    <div class="field">
      <label>Output type</label>
      ${ot ? `<pre class="code small">${esc(ot.kind)}  ${esc(ot.spec)}${ot.columns?.length ? `\nrequired columns: ${esc(ot.columns.join(', '))}` : ''}</pre>` : '<span class="muted">—</span>'}
    </div>
    <div class="field">
      <label>Code <span class="muted">— node_${esc(n.id)}()</span>
        <button class="btn small ghost" id="toggle-code" style="float:right">${editingCode ? 'Preview' : 'Edit code'}</button></label>
      ${editingCode
        ? `<textarea id="code-input" class="code" rows="16" spellcheck="false">${esc(n.code)}</textarea>`
        : `<pre class="code">${n.code ? highlightPython(n.code) : '<span class="muted"># no code yet</span>'}</pre>`}
    </div>
    ${err ? `<div class="field"><label>Execution error <span class="muted">(${esc(err.stage)})</span></label><div class="err-box">${esc(err.message)}</div></div>` : ''}
    ${n.repairs?.length ? `<div class="field info-box">Repaired automatically ${n.repairs.length}× after execution errors.</div>` : ''}
    <div class="row" style="margin-bottom:16px">
      <button class="btn" id="save-btn" data-busy-lock>Save</button>
      <button class="btn primary" id="propagate-btn" data-busy-lock title="The model updates the other part of this step and affected downstream steps, then reruns">Save &amp; propagate</button>
      <span class="muted" id="downstream-note"></span>
    </div>
    ${n.history.length ? `<details class="field"><summary><b>Versions</b> <span class="muted">(${n.history.length})</span></summary>
      <ul class="history">${n.history.map((h, i) => ({ h, i })).reverse().map(({ h, i }) => `<li><span class="muted">${new Date(h.t).toLocaleTimeString()}</span> before <i>${esc(h.source)}</i> <button class="btn small ghost revert" data-i="${i}" data-busy-lock>Revert</button>
        <details><summary class="muted">show</summary><div style="font-size:11px;margin:4px 0">${esc(h.requirement || '')}</div><pre class="code small">${highlightPython(h.code || '')}</pre></details></li>`).join('')}</ul></details>` : ''}`;
  const markDirty = () => { dirty = true; };
  el.querySelector('#req-input').addEventListener('input', markDirty);
  el.querySelector('#code-input')?.addEventListener('input', markDirty);
  el.querySelector('#code-input')?.addEventListener('keydown', e => {
    if (e.key === 'Tab') { e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText('    ', s, t.selectionEnd, 'end'); markDirty(); }
  });
  el.querySelector('#toggle-code').addEventListener('click', () => {
    if (editingCode && dirty) { toast('Save or discard code edits first', true); return; }
    editingCode = !editingCode; renderInspector();
  });
  const body = propagate => {
    const b = { label: $('#label-input').value, requirement: el.querySelector('#req-input').value, propagate };
    const ci = el.querySelector('#code-input');
    if (ci) b.code = ci.value;
    return b;
  };
  el.querySelector('#save-btn').addEventListener('click', async () => {
    dirty = false; editingCode = false;
    await act('PUT', `/api/node/${n.id}`, body(false), 'Saved').catch(() => {});
  });
  el.querySelector('#propagate-btn').addEventListener('click', async () => {
    dirty = false; editingCode = false;
    await act('PUT', `/api/node/${n.id}`, body(true), 'Change propagated').catch(() => {});
  });
  el.querySelectorAll('.revert').forEach(b => b.addEventListener('click', () => act('POST', `/api/node/${n.id}/revert`, { index: Number(b.dataset.i) }, 'Reverted').catch(() => {})));
  api('GET', `/api/node/${n.id}/downstream`).then(ds => {
    const note = el.querySelector('#downstream-note');
    if (note) note.textContent = ds.length ? `may update ${ds.length} downstream step(s)` : '';
  }).catch(() => {});
  if (S.busy) el.querySelectorAll('[data-busy-lock]').forEach(b => (b.disabled = true));
}

// --- Output: node_values / node_plots ---
function renderOutput(n, el) {
  const r = n.result;
  if (!r) { el.innerHTML = '<span class="muted">Not run yet.</span>'; return; }
  el.innerHTML = `
    <div class="muted" style="margin-bottom:8px">Last run ${new Date(r.at).toLocaleTimeString()}</div>
    ${r.status === 'error' ? `<div class="err-box">${esc(r.stage)} error\n${esc(r.message)}</div>` : ''}
    ${r.status === 'blocked' ? `<div class="stale-box">${esc(r.message)}</div>` : ''}
    ${r.plot ? `<img class="plot-img" src="data:image/png;base64,${r.plot}" />` : ''}
    ${r.status === 'ok' ? valueTable(r.summary) : ''}
    ${r.stdout ? `<div class="field" style="margin-top:10px"><label>Printed output</label><pre class="code small">${esc(r.stdout)}</pre></div>` : ''}`;
}

// --- shared editable list for checks / tests ---
function renderItemList(n, el, field, { placeholder, codeLabel }) {
  const items = n[field];
  const save = texts => act('PUT', `/api/node/${n.id}/${field}`, { items: texts }).catch(() => {});
  const ul = document.createElement('ul');
  ul.className = 'items';
  items.forEach((it, i) => {
    const li = document.createElement('li');
    if (it.passed !== undefined) li.className = it.passed ? 'pass' : 'fail';
    li.innerHTML = `<div class="item-row">
        <span>${it.passed === undefined ? '○' : it.passed ? '✓' : '✗'}</span>
        <input class="item-text" value="${esc(it.text)}" />
        <span class="src ${it.source === 'model' ? 'model' : ''}">${it.source === 'model' ? 'suggested' : 'analyst'}</span>
        <button class="btn small ghost del" title="Remove">×</button></div>
      ${it.passed === false && it.message ? `<div class="msg">${esc(it.message)}</div>` : ''}
      ${it.code ? `<details><summary class="muted">${codeLabel}</summary><pre class="code small">${highlightPython(it.code)}</pre></details>` : ''}`;
    li.querySelector('.item-text').addEventListener('change', e => save(items.map((x, j) => (j === i ? e.target.value : x.text))));
    li.querySelector('.del').addEventListener('click', () => save(items.filter((_, j) => j !== i).map(x => x.text)));
    ul.appendChild(li);
  });
  el.appendChild(ul);
  const add = document.createElement('div');
  add.className = 'row';
  add.innerHTML = `<input class="new-item" style="flex:1;padding:6px;border:1px solid var(--line);border-radius:6px;font:inherit" placeholder="${esc(placeholder)}" /><button class="btn small">Add</button>`;
  const doAdd = () => { const v = add.querySelector('input').value.trim(); if (v) save([...items.map(x => x.text), v]); };
  add.querySelector('button').addEventListener('click', doAdd);
  add.querySelector('input').addEventListener('keydown', e => { if (e.key === 'Enter') doAdd(); });
  el.appendChild(add);
}

// --- process 7: checks ---
function renderChecks(n, el) {
  el.innerHTML = `<div class="muted" style="margin-bottom:8px">Statements this step's output should satisfy. They are translated into assertions and run against the output.</div>`;
  renderItemList(n, el, 'checks', { placeholder: 'e.g. revenue is never negative', codeLabel: 'assertion code' });
  const anyFailing = S.graph.nodes.some(x => x.checks.some(c => c.passed === false));
  const bar = document.createElement('div');
  bar.className = 'row';
  bar.style.marginTop = '12px';
  bar.innerHTML = `<button class="btn" id="suggest-checks" data-busy-lock>Suggest more</button>
    <button class="btn primary" id="run-checks" data-busy-lock>Run all checks</button>
    <button class="btn danger" id="fix-checks" data-busy-lock ${anyFailing ? '' : 'disabled'} title="Model adjusts requirements and code of steps with failing checks, then reruns">Fix</button>`;
  el.appendChild(bar);
  bar.querySelector('#suggest-checks').addEventListener('click', () => act('POST', `/api/node/${n.id}/checks/suggest`).catch(() => {}));
  bar.querySelector('#run-checks').addEventListener('click', () => act('POST', '/api/checks/run', null, 'Checks finished').catch(() => {}));
  // fix_request (instruction categorical): the single "Fix" choice
  bar.querySelector('#fix-checks').addEventListener('click', () => act('POST', '/api/checks/fix', { fix_request: 'fix_failing_checks' }, 'Fix applied and checks rerun').catch(() => {}));
  if (S.busy) bar.querySelectorAll('button').forEach(b => (b.disabled = true));
}

// --- process 8: unit tests ---
function renderTests(n, el) {
  el.innerHTML = `<div class="muted" style="margin-bottom:8px">Input scenarios and expected outcomes for this step alone. Tests call <code>node_${esc(n.id)}()</code> with small inputs.</div>`;
  renderItemList(n, el, 'tests', { placeholder: 'e.g. Given an empty table, returns an empty table with the same columns', codeLabel: 'test code' });
  const bar = document.createElement('div');
  bar.className = 'row';
  bar.style.marginTop = '12px';
  bar.innerHTML = `<button class="btn" id="suggest-tests" data-busy-lock>Suggest tests</button>
    <button class="btn primary" id="run-tests" data-busy-lock>Run tests</button>`;
  el.appendChild(bar);
  bar.querySelector('#suggest-tests').addEventListener('click', () => act('POST', `/api/node/${n.id}/tests/suggest`).catch(() => {}));
  bar.querySelector('#run-tests').addEventListener('click', () => act('POST', `/api/node/${n.id}/tests/run`, null, 'Tests finished').catch(() => {}));
  if (S.busy) bar.querySelectorAll('button').forEach(b => (b.disabled = true));
}

// --- process 9: qualitative plot assertion ---
function renderVisual(n, el) {
  const plot = n.result?.plot;
  el.innerHTML = `
    ${plot ? `<img class="plot-img" src="data:image/png;base64,${plot}" />` : '<div class="muted">No plot yet — Build &amp; run first.</div>'}
    <div class="field" style="margin-top:10px">
      <label>Visual check <span class="muted">— a statement about what the plot should show</span></label>
      <div class="row"><input id="vc-input" style="flex:1;padding:6px;border:1px solid var(--line);border-radius:6px;font:inherit" placeholder="e.g. the colors clearly distinguish the regions" />
      <button class="btn primary" id="vc-btn" data-busy-lock ${plot && !S.busy ? '' : 'disabled'}>Check</button></div>
    </div>
    <ul class="items">${n.visualChecks.slice().reverse().map(v => `<li><div class="item-row"><span class="verdict ${v.verdict}">${v.verdict.replace(/_/g, ' ')}</span><span style="flex:1">${esc(v.text)}</span></div>
      ${v.plotHash !== n.result?.plotHash ? '<div class="muted" style="font-size:11px">judged on an earlier version of the plot</div>' : ''}</li>`).join('')}</ul>`;
  const go = () => {
    const text = el.querySelector('#vc-input').value.trim();
    if (text) act('POST', `/api/node/${n.id}/visual-check`, { text }).catch(() => {});
  };
  el.querySelector('#vc-btn').addEventListener('click', go);
  el.querySelector('#vc-input').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
}

// ---------------- chat (processes 4 & 5) ----------------
let lastChatLen = -1;
function renderChat() {
  const pending = S.busy === 'answering question' || S.busy === 'applying chat edit';
  const key = S.chat.length + (pending ? 'p' : '');
  if (key === lastChatLen) return;
  lastChatLen = key;
  const el = $('#chat-log');
  el.innerHTML = S.chat.map(m => {
    if (m.role === 'user') return `<div class="msg-bubble user"><div class="mode">${m.mode === 'edit' ? 'edit request' : 'question'}</div>${esc(m.text)}</div>`;
    let extra = '';
    if (m.exploration) {
      const st = m.exploration.statistics || {};
      extra = `<details><summary>Exploration (code, statistics${m.exploration.histograms.length ? ', plots' : ''})</summary>
        <pre class="code small">${highlightPython(m.exploration.code)}</pre>
        ${m.exploration.error ? `<div class="err-box">${esc(m.exploration.error)}</div>` : ''}
        ${Object.keys(st).length ? `<table class="data" style="margin-top:4px">${Object.entries(st).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</td></tr>`).join('')}</table>` : ''}
        ${m.exploration.histograms.map(h => `<img src="data:image/png;base64,${h}" />`).join('')}
      </details>`;
    }
    if (m.calls) {
      extra = m.applied?.length ? `<details open><summary>Graph edits applied</summary><ul>${m.applied.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>` : '';
    }
    return `<div class="msg-bubble assistant">${md(m.text || '')}${extra}</div>`;
  }).join('') + (pending ? '<div class="msg-bubble assistant"><span class="spinner" style="display:inline-block"></span> working…</div>' : '')
    + (!S.chat.length ? `<div class="muted">Ask a question about your data or results (Ask), or request a change to the analysis such as “make the bar chart use one color per region” (Edit).</div>` : '');
  el.scrollTop = el.scrollHeight;
}

document.querySelectorAll('#chat-mode button').forEach(b => b.addEventListener('click', () => {
  chatMode = b.dataset.mode;
  document.querySelectorAll('#chat-mode button').forEach(x => x.classList.toggle('active', x === b));
  $('#chat-input').placeholder = chatMode === 'ask' ? 'Ask about the data or results…' : 'Describe a change to the analysis…';
}));
$('#chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#chat-input').value.trim();
  if (!text) return;
  $('#chat-input').value = '';
  await act('POST', '/api/chat', { mode: chatMode, text }).catch(() => { $('#chat-input').value = text; });
});
$('#chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chat-form').requestSubmit(); } });

// ---------------- start ----------------
(async () => {
  await refresh();
  for (const entry of S.log.slice(-80)) appendLog(entry);
  connectEvents();
})();
