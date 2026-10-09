// System X frontend. Names follow the design: task = r1, graph = r2, prompt = r3, code = r4,
// segments = r5*, review = r6, suggestions = r7*, selectionText = r8, matches = r9*,
// code highlight = r10, outputs = r11*, changes = r12*, compare view = r13.
import hljs from '/vendor/hljs/core.min.js';
import python from '/vendor/hljs/languages/python.min.js';
import {
  emptyGraph, cloneGraph, newNodeId, topoOrder, parentsOf, stepNumbers, layoutGraph, addEdge,
  translateGraphToPrompt, composeGraph, syncGraphAfterCodeEdit, matchesToHighlights, extractChanges, diffLines,
} from '/shared/tools.js';

hljs.registerLanguage('python', python);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STORE = 'systemx-state-v1';

function fresh() {
  return {
    task: '', dataset: '', graph: emptyGraph(), prompt: '', code: '', segments: [], review: '', suggestions: [],
    selectionText: '', selectionNodeId: null, matches: [], outputs: null, history: [], removed: [],
    gv: 0, cv: 0, selectedNode: null, compareBase: 0, codeLinked: false,
  };
}
let state = load();
let datasets = [];
let busy = false;
let editing = false;

function load() {
  try { return { ...fresh(), ...JSON.parse(localStorage.getItem(STORE)) }; } catch { return fresh(); }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch { // figures can be large; drop them from storage if over quota
    localStorage.setItem(STORE, JSON.stringify({ ...state, outputs: null }));
  }
}

// ------------------------------------------------------------------ API + async handling (~)

async function api(path, body) {
  const res = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function withBusy(label, fn) {
  if (busy) return;
  busy = true;
  $('busy-label').textContent = label;
  $('busy').hidden = false;
  renderButtons();
  try { await fn(); }
  catch (e) { toast(e.message); console.error(e); }
  finally { busy = false; $('busy').hidden = true; save(); render(); }
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 6000);
}

function snapshot(label) {
  state.history.push({ label, gv: state.gv, cv: state.cv, graph: cloneGraph(state.graph), code: state.code, t: Date.now() });
}

function setGraph(g, { bump = true } = {}) {
  state.graph = g;
  if (bump) state.gv += 1;
}
function setCode(code) {
  state.code = code;
  state.cv += 1;
  state.matches = [];
}

// ------------------------------------------------------------------ Process 1
// (r1) -> [human decompose] -> (r2_1) -> [tool_1 translate] -> (r2_1 + r3_1) -> [model generate]~ -> (r2_1 + r4_1)

async function process1Generate() {
  if (!state.graph.nodes.length) return toast('Add at least one step first.');
  const ds = datasets.find((d) => d.name === state.dataset);
  await withBusy('Model is writing code from your steps…', async () => {
    state.prompt = translateGraphToPrompt(state.task, state.graph, ds); // tool_1 translate
    render();
    const { code } = await api('generate-code', { prompt: state.prompt }); // model generate
    for (const n of state.graph.nodes) n.status = 'synced';
    setCode(code);
    state.gv = 1; // r2_1
    state.cv = 1; // r4_1
    state.history = [];
    state.removed = [];
    state.review = '';
    state.suggestions = [];
    state.outputs = null;
    snapshot('Initial steps + generated code');
    state.compareBase = 0;
  });
  if (state.code) await process2Decompose(true); // P2 continues from P1
}

// ------------------------------------------------------------------ Process 2
// (r2 + r4) -> [model decompose]~ -> (+ r5*) -> [tool_1 compose] -> (r2_2 + r4)

async function process2Decompose(thenReview = false) {
  if (!state.code) return;
  await withBusy('Model is linking code back to your steps…', async () => {
    const { segments } = await api('decompose-code', { graph: state.graph, code: state.code });
    state.segments = segments;
    setGraph(composeGraph(state.graph, segments, state.code.split('\n').length)); // tool_1 compose
    state.codeLinked = true;
    snapshot('Code linked to steps');
  });
  if (thenReview && state.codeLinked) await process3Review(); // P3 continues from P2
}

// ------------------------------------------------------------------ Process 3
// (r2_2 + r4_1) -> [model generate]~ -> (+ r6) -> [human modify] -> (r2_3) -> [model modify]~ -> (r4_2)

async function process3Review() {
  await withBusy('Model is reviewing your steps…', async () => {
    const { note } = await api('review-steps', { graph: state.graph, code: state.code });
    state.review = note;
    activateTab('assistant');
  });
}

// model modify (shared by P3, P4, P7): update code so it matches the edited steps
async function modelModifyCode(label) {
  if (!state.code) return process1Generate();
  await withBusy('Model is updating the code to match your steps…', async () => {
    const { code } = await api('modify-code', { graph: state.graph, code: state.code, dataset: state.dataset, removedSteps: state.removed });
    setCode(code);
    for (const n of state.graph.nodes) { n.status = 'synced'; n.codeRanges = []; }
    state.codeLinked = false;
    state.removed = [];
    snapshot(label);
  });
}

// ------------------------------------------------------------------ Process 4
// (r2_3 + r4_2) -> [model generate]~ -> (+ r7*) -> [human select] -> (r2_4) -> [model modify]~ -> (r4_3)

async function process4Suggest() {
  await withBusy('Model is suggesting next steps…', async () => {
    const { suggestions } = await api('suggest-steps', { graph: state.graph, code: state.code });
    state.suggestions = suggestions;
    activateTab('assistant');
  });
}

async function process4Select(i) {
  const text = state.suggestions[i];
  if (!text) return;
  const after = state.selectedNode && state.graph.nodes.some((n) => n.id === state.selectedNode) ? state.selectedNode : topoOrder(state.graph).at(-1);
  const g = cloneGraph(state.graph);
  const id = newNodeId();
  g.nodes.push({ id, text, origin: 'user', status: 'pending', codeRanges: [] });
  if (after) addEdge(g, after, id);
  setGraph(g);
  state.suggestions.splice(i, 1);
  state.selectedNode = id;
  render();
  await modelModifyCode('Suggested step added');
}

// ------------------------------------------------------------------ Process 5
// (r2_4 + r4_3) -> [human select] -> (+ r8) -> [model match] -> (+ r9*) -> [tool_1 translate] -> (r10)

async function process5Match() {
  const node = state.graph.nodes.find((n) => n.id === state.selectedNode);
  if (!node || !state.code) return;
  const sel = state.selectionText?.trim() && state.selectionNodeId === node.id ? state.selectionText.trim() : node.text;
  await withBusy('Model is finding the matching code…', async () => {
    const { matches } = await api('match-selection', { selection: sel, stepText: node.text, graph: state.graph, code: state.code });
    state.matches = matches.map((m) => ({ ...m, selection: sel }));
    if (!matches.length) toast('No matching code found for that selection.');
  });
  scrollToLine(state.matches[0]?.startLine);
}

// ------------------------------------------------------------------ Process 6
// (r2_4 + r4_3) -> [human modify] -> (r4_4) -> [tool_1 modify] -> (r2_5 + r4_4)

function startEdit() {
  editing = true;
  $('code-editor').value = state.code;
  render();
  $('code-editor').focus();
}
function applyEdit() {
  const newCode = $('code-editor').value.replace(/\s+$/, '') + '\n';
  editing = false;
  if (newCode !== state.code) {
    const oldCode = state.code;
    setCode(newCode); // human modify
    setGraph(syncGraphAfterCodeEdit(state.graph, oldCode, newCode)); // tool_1 modify
    snapshot('Code edited by hand');
  }
  save();
  render();
}

// ------------------------------------------------------------------ Process 7 (loop)
// (r2_5 + r4_4) -> [human modify] -> (r2_6) -> [model modify]~ -> back to (r2_5 + r4_4)
// Human edits steps in the editor; "Update code from steps" runs model modify; repeatable.

// ------------------------------------------------------------------ Process 8
// (r4_4) -> [tool_2 execute] -> (r11*)

async function process8Run() {
  if (!state.code) return;
  await withBusy('Running the code…', async () => {
    const out = await api('execute', { code: state.code, dataset: state.dataset });
    state.outputs = { ...out, cv: state.cv, t: Date.now() };
    activateTab('output');
  });
}

// ------------------------------------------------------------------ Graph editing (human decompose / modify)

function markChanged(node) {
  if (state.code) node.status = 'pending';
}
function addStep() {
  const g = state.graph;
  const id = newNodeId();
  const after = state.selectedNode && g.nodes.some((n) => n.id === state.selectedNode) ? state.selectedNode : topoOrder(g).at(-1);
  g.nodes.push({ id, text: '', origin: 'user', status: state.code ? 'pending' : 'synced', codeRanges: [] });
  if (after) addEdge(g, after, id);
  state.gv += 1;
  state.selectedNode = id;
  save();
  render();
  setTimeout(() => $('node-text')?.focus(), 0);
}
function deleteStep(id) {
  const g = state.graph;
  const node = g.nodes.find((n) => n.id === id);
  if (!node) return;
  const parents = parentsOf(g, id);
  const children = g.edges.filter((e) => e.from === id).map((e) => e.to);
  g.nodes = g.nodes.filter((n) => n.id !== id);
  g.edges = g.edges.filter((e) => e.from !== id && e.to !== id);
  for (const p of parents) for (const c of children) addEdge(g, p, c); // keep the chain connected
  if (state.code && node.text.trim()) state.removed.push(node.text);
  state.gv += 1;
  state.selectedNode = null;
  save();
  render();
}
function toggleDependency(id, parent, on) {
  const g = state.graph;
  if (on) addEdge(g, parent, id);
  else g.edges = g.edges.filter((e) => !(e.from === parent && e.to === id));
  markChanged(g.nodes.find((n) => n.id === id));
  state.gv += 1;
  save();
  render();
}

// ------------------------------------------------------------------ Rendering

function render() {
  $('task').value !== state.task && ($('task').value = state.task);
  renderDatasets();
  renderGraph();
  renderNodeEditor();
  renderCode();
  renderAssistant();
  renderOutput();
  renderCompare();
  renderPrompt();
  renderHistory();
  renderButtons();
  $('versions').textContent = state.code ? `steps v${state.gv} · code v${state.cv}` : '';
}

function renderButtons() {
  const has = !!state.code;
  const pending = state.graph.nodes.some((n) => n.status === 'pending') || state.removed.length > 0;
  $('generate').hidden = has;
  $('update-code').hidden = !has;
  $('update-code').disabled = busy || !pending;
  $('update-code').title = pending ? '' : 'Edit, add or remove a step first';
  for (const id of ['generate', 'add-step', 'relink', 'edit-code', 'run']) $(id).disabled = busy;
  $('relink').disabled = busy || !has || editing;
  $('run').disabled = busy || !has || editing;
  $('edit-code').hidden = editing || !has;
  $('apply-edit').hidden = !editing;
  $('cancel-edit').hidden = !editing;
  document.querySelectorAll('[data-busy]').forEach((b) => (b.disabled = busy));
}

function renderDatasets() {
  const sel = $('dataset');
  sel.innerHTML = datasets.map((d) => `<option value="${esc(d.name)}">${esc(d.name)} (${d.rows} rows)</option>`).join('');
  if (!datasets.some((d) => d.name === state.dataset) && datasets.length) state.dataset = datasets[0].name;
  sel.value = state.dataset;
}

const NODE_W = 168;
const NODE_H = 58;
const GAP_Y = 34;
function renderGraph() {
  const g = state.graph;
  const svg = $('graph');
  $('graph-empty').hidden = g.nodes.length > 0;
  if (!g.nodes.length) { svg.innerHTML = ''; svg.setAttribute('height', 0); return; }
  const { pos, layers } = layoutGraph(g);
  const width = Math.max($('graph-wrap').clientWidth - 2, 300);
  const maxCount = Math.max(...[...pos.values()].map((p) => p.count));
  const w = Math.min(NODE_W * 1.6, (width - 16) / maxCount - 12);
  const height = layers * (NODE_H + GAP_Y) + 10;
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  const xy = (id) => {
    const p = pos.get(id);
    const slot = width / p.count;
    return { x: slot * p.index + (slot - w) / 2, y: 8 + p.layer * (NODE_H + GAP_Y) };
  };
  const nums = stepNumbers(g);
  const highlightIds = new Set(state.matches.length ? [state.selectedNode] : []);
  let html = '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#98a2b3"/></marker></defs>';
  for (const e of g.edges) {
    if (!pos.has(e.from) || !pos.has(e.to)) continue;
    const a = xy(e.from);
    const b = xy(e.to);
    const x1 = a.x + w / 2, y1 = a.y + NODE_H, x2 = b.x + w / 2, y2 = b.y - 2;
    html += `<path class="edge" d="M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}" marker-end="url(#arrow)"/>`;
  }
  for (const n of g.nodes) {
    const { x, y } = xy(n.id);
    const ranges = (n.codeRanges || []).map((r) => (r.start === r.end ? `L${r.start}` : `L${r.start}–${r.end}`)).join(', ');
    const cls = ['node', `o-${n.origin}`, `s-${n.status}`, n.id === state.selectedNode ? 'selected' : '', highlightIds.has(n.id) ? 'matched' : ''].join(' ');
    html += `<foreignObject x="${x}" y="${y}" width="${w}" height="${NODE_H}"><div xmlns="http://www.w3.org/1999/xhtml" class="${cls}" data-node="${esc(n.id)}">
      <div class="ntext"><b>${nums.get(n.id)}.</b> ${esc(n.text) || '<i>empty step</i>'}</div>
      <div class="nmeta">${ranges ? `<span class="rng">${ranges}</span>` : ''}${n.status === 'pending' ? '<span class="badge pending">changed</span>' : ''}${n.status === 'code-edited' ? '<span class="badge edited">code edited</span>' : ''}</div>
    </div></foreignObject>`;
  }
  svg.innerHTML = html;
}

function renderNodeEditor() {
  const el = $('node-editor');
  const n = state.graph.nodes.find((x) => x.id === state.selectedNode);
  if (!n) { el.innerHTML = '<div class="empty small">Select a step to edit it.</div>'; return; }
  const nums = stepNumbers(state.graph);
  const parents = new Set(parentsOf(state.graph, n.id));
  const others = topoOrder(state.graph).filter((id) => id !== n.id);
  const focused = document.activeElement?.id === 'node-text';
  if (focused && el.dataset.node === n.id) return; // don't clobber typing
  el.dataset.node = n.id;
  el.innerHTML = `
    <div class="ne-head">Step ${nums.get(n.id)} <span class="origin">${{ user: 'written by you', model: 'added by the model from its code', code: 'from hand-written code' }[n.origin]}</span></div>
    <textarea id="node-text" rows="3" placeholder="What should this step do?">${esc(n.text)}</textarea>
    ${others.length ? `<div class="deps">Uses result of: ${others.map((id) => `<label><input type="checkbox" data-dep="${esc(id)}" ${parents.has(id) ? 'checked' : ''}/> ${nums.get(id)}</label>`).join('')}</div>` : ''}
    <div class="ne-actions">
      <button id="find-in-code" data-busy ${state.code ? '' : 'disabled'} title="Select words in the step text first, or match the whole step">🔎 Find in code</button>
      <span id="sel-preview" class="hint"></span>
      <button id="delete-step" class="danger">Delete step</button>
    </div>`;
  updateSelPreview();
}

function updateSelPreview() {
  const p = $('sel-preview');
  if (!p) return;
  p.textContent = state.selectionText && state.selectionNodeId === state.selectedNode ? `selection: “${state.selectionText.slice(0, 40)}”` : 'whole step';
}

function renderCode() {
  const view = $('code-view');
  const editor = $('code-editor');
  editor.hidden = !editing;
  view.hidden = editing;
  if (!state.code) { view.innerHTML = '<div class="empty">Code appears here after you generate it from your steps.</div>'; $('match-bar').hidden = true; return; }
  const highlighted = hljs.highlight(state.code, { language: 'python' }).value;
  const lines = splitHighlighted(highlighted);
  const hl = matchesToHighlights(state.matches, lines.length); // tool_1 translate (r9* -> r10)
  const sel = state.graph.nodes.find((n) => n.id === state.selectedNode);
  const owned = new Set();
  for (const r of sel?.codeRanges || []) for (let l = r.start; l <= r.end; l++) owned.add(l);
  view.innerHTML = lines.map((html, i) => {
    const ln = i + 1;
    const m = hl.has(ln) ? ` match m${hl.get(ln) % 4}` : '';
    const o = owned.has(ln) ? ' owned' : '';
    return `<div class="ln${m}${o}" data-line="${ln}"><span class="num">${ln}</span><span class="src">${html || ' '}</span></div>`;
  }).join('');
  const bar = $('match-bar');
  bar.hidden = !state.matches.length;
  if (state.matches.length) {
    bar.innerHTML = `<b>Code for “${esc(state.matches[0].selection.slice(0, 60))}”</b>` + state.matches.map((m, i) =>
      `<button class="mchip m${i % 4}" data-goto="${m.startLine}">L${m.startLine}${m.endLine > m.startLine ? '–' + m.endLine : ''}: ${esc(m.explanation)}</button>`).join('') +
      '<button id="clear-match" class="ghost">clear</button>';
  }
}

// Split highlight.js HTML into lines while keeping spans balanced.
function splitHighlighted(html) {
  const out = [];
  let open = [];
  let cur = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { open.push(m[1]); cur += m[1]; }
    else if (m[2]) { open.pop(); cur += m[2]; }
    else if (m[3]) { cur += '</span>'.repeat(open.length); out.push(cur); cur = open.join(''); }
    else cur += m[4];
  }
  out.push(cur);
  if (out.length > 1 && out.at(-1).replace(/<[^>]+>/g, '') === '') out.pop();
  return out;
}

function scrollToLine(line) {
  if (!line) return;
  document.querySelector(`#code-view [data-line="${line}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function renderAssistant() {
  const el = $('tab-assistant');
  if (!state.code) {
    el.innerHTML = `<div class="empty">1. Write the task and choose a dataset.<br>2. Break it into steps (＋ Add step, link steps they depend on).<br>3. Generate code. The model links code to your steps, reviews them, and can suggest next steps.</div>`;
    return;
  }
  el.innerHTML = `
    <div class="card">
      <div class="card-head"><h3>Review of your steps</h3><button id="review-again" data-busy class="ghost">↻ Review again</button></div>
      ${state.review ? `<p class="note">${esc(state.review)}</p><p class="hint">Edit the steps on the left, then press <b>Update code from steps</b>.</p>` : '<p class="hint">No review yet.</p>'}
    </div>
    <div class="card">
      <div class="card-head"><h3>Next steps</h3><button id="suggest" data-busy>${state.suggestions.length ? '↻ Suggest again' : 'Suggest next steps'}</button></div>
      ${state.suggestions.length ? `<p class="hint">Click one to add it ${state.selectedNode ? 'after the selected step' : 'at the end'} and update the code.</p>
        <ul class="suggestions">${state.suggestions.map((s, i) => `<li><button class="sugg" data-busy data-sugg="${i}">＋ ${esc(s)}</button></li>`).join('')}</ul>` : '<p class="hint">The model proposes steps that build on what you have.</p>'}
    </div>`;
}

function renderOutput() {
  const el = $('tab-output');
  const o = state.outputs;
  if (!o) { el.innerHTML = '<div class="empty">Press ▶ Run to execute the code. Charts and printed results appear here.</div>'; return; }
  const stale = o.cv !== state.cv ? '<p class="warn">Code changed since this run — run again to refresh.</p>' : '';
  el.innerHTML = `${stale}
    ${o.error ? `<pre class="error">${esc(o.error)}</pre>` : ''}
    <div class="gallery">${(o.figures || []).map((f, i) => `<figure><img src="data:image/png;base64,${f.png}" alt="${esc(f.title || 'figure ' + (i + 1))}"/><figcaption>${esc(f.title || 'Figure ' + (i + 1))}</figcaption></figure>`).join('') || '<p class="hint">No figures produced.</p>'}</div>
    ${o.stdout ? `<h3>Printed output</h3><pre class="stdout">${esc(o.stdout)}</pre>` : ''}`;
}

// ------------------------------------------------------------------ Process 9
// (r2_1 + r4_1 + r2_5 + r4_4) -> [tool_1 extract] -> (r12*) -> [tool_1 translate] -> (r13)

function renderCompare() {
  const el = $('tab-compare');
  if (!state.history.length) { el.innerHTML = '<div class="empty">After code is generated you can compare the current steps and code with an earlier version.</div>'; return; }
  const base = state.history[Math.min(state.compareBase, state.history.length - 1)];
  const changes = extractChanges(base.graph, base.code, state.graph, state.code); // tool_1 extract
  const steps = changes.filter((c) => c.kind === 'step');
  const links = changes.filter((c) => c.kind === 'link');
  const added = changes.filter((c) => c.kind === 'code' && c.change === 'added').length;
  const removed = changes.filter((c) => c.kind === 'code' && c.change === 'removed').length;
  // tool_1 translate: union step list + code diff
  const changeById = new Map(steps.map((c) => [c.id, c]));
  const curNums = stepNumbers(state.graph);
  const union = [...topoOrder(state.graph).map((id) => state.graph.nodes.find((n) => n.id === id)), ...steps.filter((c) => c.change === 'removed').map((c) => ({ id: c.id, text: c.text, origin: c.origin }))];
  const stepRows = union.map((n) => {
    const c = changeById.get(n.id);
    const kind = c?.change || 'same';
    const num = curNums.get(n.id) ? `${curNums.get(n.id)}.` : '–';
    const before = kind === 'modified' ? `<div class="before">was: ${esc(c.before)}</div>` : '';
    return `<li class="cmp-${kind} o-${n.origin}"><span class="tag">${kind === 'same' ? '' : kind}</span><b>${num}</b> ${esc(n.text)}${before}</li>`;
  }).join('');
  const diff = diffLines(base.code, state.code);
  const codeRows = diff.map((op) => `<div class="d-${op.type}"><span class="num">${op.a ?? ''}</span><span class="num">${op.b ?? ''}</span><span class="sign">${op.type === 'add' ? '+' : op.type === 'del' ? '−' : ' '}</span><span>${esc(op.text) || ' '}</span></div>`).join('');
  el.innerHTML = `
    <label>Compare current with <select id="compare-base">${state.history.map((h, i) => `<option value="${i}" ${i === state.compareBase ? 'selected' : ''}>#${i + 1} ${esc(h.label)} (steps v${h.gv}, code v${h.cv})</option>`).join('')}</select></label>
    <div class="summary">
      <span class="pill add">${steps.filter((c) => c.change === 'added').length} steps added</span>
      <span class="pill mod">${steps.filter((c) => c.change === 'modified').length} reworded</span>
      <span class="pill del">${steps.filter((c) => c.change === 'removed').length} removed</span>
      <span class="pill">${links.length} link changes</span>
      <span class="pill add">+${added} lines</span><span class="pill del">−${removed} lines</span>
    </div>
    <h3>Steps</h3><ul class="cmp-steps">${stepRows}</ul>
    <h3>Code</h3><div class="code diff">${codeRows}</div>`;
}

function renderPrompt() {
  $('tab-prompt').innerHTML = state.prompt
    ? `<p class="hint">Prompt built from your steps (tool translate) and sent to the model for the first code generation.</p><pre class="prompt">${esc(state.prompt)}</pre>`
    : `<p class="hint">Preview of the prompt that will be built from your steps:</p><pre class="prompt">${esc(translateGraphToPrompt(state.task, state.graph, datasets.find((d) => d.name === state.dataset)))}</pre>`;
}

function renderHistory() {
  const el = $('tab-history');
  if (!state.history.length) { el.innerHTML = '<div class="empty">Versions of steps and code are listed here.</div>'; return; }
  el.innerHTML = `<ol class="history">${state.history.map((h, i) => `<li><b>${esc(h.label)}</b> <span class="hint">steps v${h.gv} · code v${h.cv} · ${new Date(h.t).toLocaleTimeString()}</span>
    <button class="ghost" data-compare="${i}">compare</button><button class="ghost" data-busy data-restore="${i}">restore</button></li>`).join('')}</ol>`;
}

function activateTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== `tab-${name}`));
}

// ------------------------------------------------------------------ Events

function bind() {
  $('task').addEventListener('input', (e) => { state.task = e.target.value; save(); renderPrompt(); });
  $('dataset').addEventListener('change', (e) => { state.dataset = e.target.value; save(); renderPrompt(); });
  $('upload').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const info = await api('datasets', { name: f.name, content: await f.text() });
      datasets = datasets.filter((d) => d.name !== info.name).concat(info);
      state.dataset = info.name;
      save();
      render();
    } catch (err) { toast(err.message); }
  });
  $('reset').addEventListener('click', () => {
    if (!confirm('Start a new session? Current steps, code and history are cleared.')) return;
    state = fresh();
    editing = false;
    save();
    render();
  });
  $('add-step').addEventListener('click', addStep);
  $('generate').addEventListener('click', process1Generate);
  $('update-code').addEventListener('click', () => modelModifyCode('Code updated from edited steps'));
  $('relink').addEventListener('click', () => process2Decompose(false));
  $('edit-code').addEventListener('click', startEdit);
  $('apply-edit').addEventListener('click', applyEdit);
  $('cancel-edit').addEventListener('click', () => { editing = false; render(); });
  $('run').addEventListener('click', process8Run);
  $('code-editor').addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
  });

  $('graph').addEventListener('click', (e) => {
    const id = e.target.closest('[data-node]')?.dataset.node;
    if (!id) return;
    if (state.selectedNode !== id) { state.selectionText = ''; state.selectionNodeId = null; }
    state.selectedNode = id;
    save();
    render();
  });

  const ne = $('node-editor');
  ne.addEventListener('input', (e) => {
    if (e.target.id !== 'node-text') return;
    const n = state.graph.nodes.find((x) => x.id === state.selectedNode);
    if (!n) return;
    if (n.text !== e.target.value && n.status !== 'pending') state.gv += 1;
    n.text = e.target.value;
    markChanged(n);
    save();
    renderGraph();
    renderButtons();
    renderPrompt();
  });
  // human select (P5): text selected inside the step becomes r8
  const captureSel = (e) => {
    if (e.target.id !== 'node-text') return;
    const t = e.target;
    state.selectionText = t.value.slice(t.selectionStart, t.selectionEnd);
    state.selectionNodeId = state.selectedNode;
    updateSelPreview();
  };
  ne.addEventListener('mouseup', captureSel);
  ne.addEventListener('keyup', captureSel);
  ne.addEventListener('change', (e) => {
    if (e.target.dataset.dep) toggleDependency(state.selectedNode, e.target.dataset.dep, e.target.checked);
  });
  ne.addEventListener('click', (e) => {
    if (e.target.id === 'delete-step') deleteStep(state.selectedNode);
    if (e.target.id === 'find-in-code') process5Match();
  });

  $('code-col').addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) scrollToLine(Number(g.dataset.goto));
    if (e.target.id === 'clear-match') { state.matches = []; save(); render(); }
  });

  $('tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) activateTab(e.target.dataset.tab); });
  $('side-col').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'review-again') process3Review();
    if (t.id === 'suggest') process4Suggest();
    if (t.dataset.sugg) process4Select(Number(t.dataset.sugg));
    if (t.dataset.compare) { state.compareBase = Number(t.dataset.compare); save(); renderCompare(); activateTab('compare'); }
    if (t.dataset.restore) {
      const h = state.history[Number(t.dataset.restore)];
      state.graph = cloneGraph(h.graph);
      setCode(h.code);
      state.gv += 1;
      snapshot(`Restored #${Number(t.dataset.restore) + 1}`);
      save();
      render();
    }
  });
  $('side-col').addEventListener('change', (e) => {
    if (e.target.id === 'compare-base') { state.compareBase = Number(e.target.value); save(); renderCompare(); }
  });
  window.addEventListener('resize', renderGraph);
}

async function init() {
  bind();
  try { datasets = await (await fetch('/api/datasets')).json(); } catch { datasets = []; }
  render();
}
init();
