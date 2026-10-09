// System X frontend. Process numbers refer to design.json.
import { NODE_TYPES, extractHandles, fillTemplate, handlesOf, syncHandles, makeNode, newId, topoOrder, asText } from './shared/chain.mjs';
import { JS_PRESETS } from './shared/presets.mjs';

// ---------- state ----------
const state = {
  chainList: [],
  chain: null, // chain (artifact graph); versions chain_1 -> chain_2 are in-place edits saved to the server
  selectedNodeId: null,
  selectedEdgeId: null,
  testDrafts: {}, // nodeId -> test_input
  testing: {}, // nodeId -> bool
  runs: [], // all runs of this chain (session + saved)
  runId: null, // currently displayed base run (process 4)
  debugRunId: null, // latest downstream rerun (process 5)
  running: new Set(), // nodeIds executing now
  busy: false,
  editing: null, // { nodeId, text } breakpoint edit
  chainInput: '',
};

const $ = (sel) => document.querySelector(sel);
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const api = async (url, opts = {}) => {
  const res = await fetch(url, { headers: { 'content-type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
  return res.json();
};
const nodeById = (id) => state.chain?.nodes.find((n) => n.id === id);
const preview = (v, n = 220) => { const s = asText(v); return s.length > n ? s.slice(0, n) + '…' : s; };

// ---------- persistence ----------
let saveTimer;
function save() {
  $('#save-status').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await api(`/api/chains/${state.chain.id}`, { method: 'PUT', body: state.chain });
    $('#save-status').textContent = 'Saved';
  }, 500);
}

async function loadChainList(selectId) {
  state.chainList = await api('/api/chains');
  const sel = $('#chain-select');
  sel.replaceChildren(...state.chainList.map((c) => h('option', { value: c.id }, c.name)));
  const id = selectId || state.chain?.id || state.chainList[0]?.id;
  if (id) { sel.value = id; await openChain(id); }
}

async function openChain(id) {
  state.chain = await api(`/api/chains/${id}`);
  state.chain.plan ||= { goal: '', subtasks: [] };
  state.selectedNodeId = null;
  state.selectedEdgeId = null;
  state.chainInput = state.chain.lastInput || '';
  state.runs = await api(`/api/runs?chainId=${id}`);
  const last = state.runs.filter((r) => !r.parentRunId).at(-1);
  state.runId = last?.id || null;
  state.debugRunId = null;
  renderAll();
}

$('#chain-select').addEventListener('change', (e) => openChain(e.target.value));
$('#new-chain').addEventListener('click', async () => {
  const name = prompt('Name of the new chain', 'Untitled chain');
  if (!name) return;
  const chain = { id: newId('chain'), name, description: '', plan: { goal: '', subtasks: [] }, nodes: [], edges: [] };
  await api(`/api/chains/${chain.id}`, { method: 'PUT', body: chain });
  await loadChainList(chain.id);
});
$('#rename-chain').addEventListener('click', async () => {
  const name = prompt('Rename chain', state.chain.name);
  if (!name) return;
  state.chain.name = name;
  await api(`/api/chains/${state.chain.id}`, { method: 'PUT', body: state.chain });
  await loadChainList(state.chain.id);
});
$('#delete-chain').addEventListener('click', async () => {
  if (!confirm(`Delete chain "${state.chain.name}"?`)) return;
  await api(`/api/chains/${state.chain.id}`, { method: 'DELETE' });
  state.chain = null;
  await loadChainList();
});

function renderAll() {
  renderPlan();
  renderPalette();
  renderCanvas();
  renderInspector();
  renderRunPanel();
}

// ---------- process 1: author a visual chain ----------
function renderPlan() {
  const plan = state.chain.plan;
  const list = h('div', {});
  const drawSubtasks = () => {
    list.replaceChildren(
      ...plan.subtasks.map((s, i) =>
        h('div', { class: 'subtask' },
          h('input', { value: s, placeholder: `Step ${i + 1}`, oninput: (e) => { plan.subtasks[i] = e.target.value; save(); } }),
          h('button', { class: 'small', title: 'Move up', onclick: () => { if (i) { [plan.subtasks[i - 1], plan.subtasks[i]] = [plan.subtasks[i], plan.subtasks[i - 1]]; drawSubtasks(); save(); } } }, '↑'),
          h('button', { class: 'small', title: 'Remove', onclick: () => { plan.subtasks.splice(i, 1); drawSubtasks(); save(); } }, '×'),
        ),
      ),
    );
  };
  drawSubtasks();
  $('#plan-panel').replaceChildren(
    h('h3', {}, '1 · Plan the chain'),
    h('label', {}, 'Application goal'),
    h('textarea', { rows: 3, placeholder: 'e.g. A chatbot that answers music questions…', value: plan.goal, oninput: (e) => { plan.goal = e.target.value; save(); } }),
    h('label', {}, 'Subtasks (your decomposition)'),
    list,
    h('div', { class: 'row' },
      h('button', { class: 'small', onclick: () => { plan.subtasks.push(''); drawSubtasks(); save(); list.querySelector('.subtask:last-child input')?.focus(); } }, '+ Add step'),
      h('button', { class: 'small primary', title: 'Create an input node, one placeholder node per step, and an output node, connected in order', onclick: composeFromSubtasks }, 'Compose into chain'),
    ),
  );
}

function composeFromSubtasks() {
  const steps = state.chain.plan.subtasks.map((s) => s.trim()).filter(Boolean);
  if (!steps.length) return alert('Add at least one subtask first.');
  const baseY = Math.max(40, ...state.chain.nodes.map((n) => n.y + 180));
  const nodes = [makeNode('input', { x: 40, y: baseY })];
  steps.forEach((s, i) => nodes.push(makeNode('placeholder', { title: s.slice(0, 40), description: s, x: 40 + (i + 1) * 250, y: baseY })));
  nodes.push(makeNode('output', { x: 40 + (steps.length + 1) * 250, y: baseY }));
  const edges = nodes.slice(1).map((n, i) => ({ id: newId('e'), from: nodes[i].id, to: n.id, toHandle: handlesOf(n)[0] }));
  state.chain.nodes.push(...nodes);
  state.chain.edges.push(...edges);
  save();
  renderCanvas();
}

function renderPalette() {
  const add = (type, extra = {}) => {
    const wrap = $('#canvas-wrap');
    const node = makeNode(type, { x: wrap.scrollLeft + 60 + Math.random() * 80, y: wrap.scrollTop + 60 + Math.random() * 80, ...extra });
    state.chain.nodes.push(node);
    state.selectedNodeId = node.id;
    save();
    renderCanvas();
    renderInspector();
  };
  const types = ['input', 'placeholder', 'llm', 'toxicity', 'filter', 'api', 'human_select', 'output'];
  $('#palette-panel').replaceChildren(
    h('h3', {}, 'Add node'),
    h('div', { class: 'palette' },
      ...types.map((t) => h('button', { style: { borderLeftColor: NODE_TYPES[t].color }, onclick: () => add(t) }, NODE_TYPES[t].label)),
    ),
    h('label', {}, 'JavaScript helper (tool_2)'),
    h('div', { class: 'palette' },
      ...Object.entries(JS_PRESETS).map(([k, p]) =>
        h('button', { style: { borderLeftColor: NODE_TYPES.js.color }, onclick: () => add('js', { title: p.title, inputs: [...p.inputs], code: p.code, preset: k }) }, `${p.title} `, h('span', { class: 'muted small' }, p.op)),
      ),
    ),
  );
}

// ---------- canvas (chain view) ----------
function displayEntries() {
  // Base run entries, overlaid with entries recomputed in the latest downstream rerun (process 5).
  const map = {};
  const base = state.runs.find((r) => r.id === state.runId);
  for (const e of base?.trace || []) map[e.nodeId] = e;
  const dbg = state.runs.find((r) => r.id === state.debugRunId);
  for (const e of dbg?.trace || []) if (e.status !== 'cached') map[e.nodeId] = { ...e, rerun: true };
  return map;
}

function renderCanvas() {
  const entries = displayEntries();
  const container = $('#nodes');
  container.replaceChildren(
    ...state.chain.nodes.map((n) => {
      const t = NODE_TYPES[n.type] || {};
      const en = entries[n.id];
      const st = state.running.has(n.id) ? 'running' : en?.status;
      const el = h('div', { class: `node ${st ? 'st-' + st : ''} ${state.selectedNodeId === n.id ? 'selected' : ''}`, 'data-id': n.id, style: { left: n.x + 'px', top: n.y + 'px' } },
        h('div', { class: 'head', style: { background: t.color } },
          h('div', { class: 'actor' }, `${t.actor} · ${n.type}`),
          h('div', { class: 'title', title: n.title }, n.title),
          n.breakpoint ? h('span', { class: 'bp', title: 'Breakpoint' }) : null,
          n.type !== 'output' ? h('span', { class: 'port out', 'data-out': n.id, title: 'Drag to connect' }) : null,
        ),
        h('div', { class: 'handles' },
          ...handlesOf(n).map((hn) => h('div', { class: 'handle' }, h('span', { class: 'port in', 'data-in': n.id, 'data-handle': hn }), hn)),
          n.type === 'placeholder' && n.description ? h('div', { class: 'handle muted' }, n.description) : null,
        ),
        en ? h('div', { class: 'preview' }, st === 'running' ? '…' : en.skipped ? `(${en.status}) ${en.logs?.[0] || ''}` : `${en.rerun ? '↻ ' : ''}${preview(en.status === 'awaiting' ? `choose 1 of ${en.options.length}` : en.output, 160)}`) : st === 'running' ? h('div', { class: 'preview' }, h('span', { class: 'spinner' }), ' running') : null,
      );
      el.addEventListener('mousedown', (e) => onNodeMouseDown(e, n));
      return el;
    }),
  );
  drawEdges();
}

function portPos(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const c = $('#canvas').getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - c.left + r.width / 2, y: r.top - c.top + r.height / 2 };
}
const curve = (a, b) => { const dx = Math.max(40, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`; };

function drawEdges(temp) {
  const svg = $('#edges');
  const entries = displayEntries();
  const ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();
  for (const e of state.chain.edges) {
    const a = portPos(`[data-out="${e.from}"]`);
    const b = portPos(`[data-in="${e.to}"][data-handle="${e.toHandle}"]`);
    if (!a || !b) continue;
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', curve(a, b));
    const live = entries[e.from] && !entries[e.from].skipped && ['done', 'cached', 'edited'].includes(entries[e.from].status);
    p.setAttribute('class', `${state.selectedEdgeId === e.id ? 'selected' : ''} ${live ? 'live' : ''}`);
    p.addEventListener('mousedown', (ev) => { ev.stopPropagation(); state.selectedEdgeId = e.id; state.selectedNodeId = null; drawEdges(); renderInspector(); });
    svg.append(p);
  }
  if (temp) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', curve(temp.a, temp.b));
    p.setAttribute('class', 'temp');
    svg.append(p);
  }
}

function onNodeMouseDown(e, n) {
  const outPort = e.target.closest('[data-out]');
  if (outPort) return startConnect(e, n);
  if (e.target.closest('[data-in]')) return;
  state.selectedNodeId = n.id;
  state.selectedEdgeId = null;
  document.querySelectorAll('.node').forEach((el) => el.classList.toggle('selected', el.dataset.id === n.id));
  renderInspector();
  if (!e.target.closest('.head')) return;
  const el = e.currentTarget;
  const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
  const move = (ev) => {
    n.x = Math.max(0, ox + ev.clientX - sx);
    n.y = Math.max(0, oy + ev.clientY - sy);
    el.style.left = n.x + 'px';
    el.style.top = n.y + 'px';
    drawEdges();
  };
  const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); save(); };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}

function startConnect(e, n) {
  e.preventDefault();
  const a = portPos(`[data-out="${n.id}"]`);
  const c = $('#canvas').getBoundingClientRect();
  const move = (ev) => {
    drawEdges({ a, b: { x: ev.clientX - c.left, y: ev.clientY - c.top } });
    document.querySelectorAll('.port.in').forEach((p) => p.classList.toggle('hot', p === ev.target));
  };
  const up = (ev) => {
    removeEventListener('mousemove', move);
    removeEventListener('mouseup', up);
    const port = ev.target.closest?.('[data-in]');
    if (port && port.dataset.in !== n.id) {
      const edge = { id: newId('e'), from: n.id, to: port.dataset.in, toHandle: port.dataset.handle };
      const exists = state.chain.edges.some((x) => x.from === edge.from && x.to === edge.to && x.toHandle === edge.toHandle);
      if (!exists) {
        const candidate = { ...state.chain, edges: [...state.chain.edges, edge] };
        try { topoOrder(candidate); state.chain.edges.push(edge); save(); } catch { alert('That connection would create a cycle.'); }
      }
    }
    renderCanvas();
  };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
}

$('#canvas-wrap').addEventListener('mousedown', (e) => {
  if (e.target.closest('.node') || e.target.tagName === 'path') return;
  state.selectedNodeId = null;
  state.selectedEdgeId = null;
  renderCanvas();
  renderInspector();
});

addEventListener('keydown', (e) => {
  if (!['Delete', 'Backspace'].includes(e.key) || e.target.closest('input, textarea, select')) return;
  if (state.selectedEdgeId) deleteEdge(state.selectedEdgeId);
  else if (state.selectedNodeId) deleteNode(state.selectedNodeId);
});
function deleteEdge(id) {
  state.chain.edges = state.chain.edges.filter((x) => x.id !== id);
  state.selectedEdgeId = null;
  save(); renderCanvas(); renderInspector();
}
function deleteNode(id) {
  state.chain.nodes = state.chain.nodes.filter((x) => x.id !== id);
  state.chain.edges = state.chain.edges.filter((x) => x.from !== id && x.to !== id);
  state.selectedNodeId = null;
  save(); renderCanvas(); renderInspector();
}

// ---------- inspector: process 2 (configure) + process 3 (test) ----------
function renderInspector() {
  const root = $('#inspector');
  if (state.selectedEdgeId) {
    const e = state.chain.edges.find((x) => x.id === state.selectedEdgeId);
    return root.replaceChildren(h('h3', {}, 'Connection'), h('p', {}, `${nodeById(e.from)?.title} → ${nodeById(e.to)?.title} · ${e.toHandle}`), h('button', { class: 'danger', onclick: () => deleteEdge(e.id) }, 'Delete connection'));
  }
  const n = nodeById(state.selectedNodeId);
  if (!n) {
    return root.replaceChildren(
      h('h3', {}, state.chain.name),
      h('p', { class: 'muted' }, state.chain.description || 'Select a node to configure and test it.'),
      h('p', { class: 'muted small' }, `${state.chain.nodes.length} nodes · ${state.chain.edges.length} connections`),
    );
  }
  const changed = () => { save(); renderCanvas(); };
  const field = (lab, el) => [h('label', {}, lab), el];
  const parts = [
    h('h3', {}, `${NODE_TYPES[n.type].actor} · ${n.type}`),
    ...field('Title', h('input', { value: n.title, oninput: (e) => { n.title = e.target.value; changed(); } })),
    h('div', { class: 'row', style: { marginTop: '8px' } },
      h('label', { style: { margin: 0, fontWeight: 400 } }, h('input', { type: 'checkbox', style: { width: 'auto' }, checked: n.breakpoint, onchange: (e) => { n.breakpoint = e.target.checked; changed(); } }), ' Breakpoint (pause run after this node)'),
    ),
  ];

  if (n.type === 'placeholder') {
    parts.push(
      ...field('What this step should do', h('textarea', { rows: 2, value: n.description || '', oninput: (e) => { n.description = e.target.value; changed(); } })),
      ...field('Turn into', h('select', { onchange: (e) => convertPlaceholder(n, e.target.value) }, h('option', { value: '' }, 'choose a node type…'),
        ...['llm', 'toxicity', 'filter', 'api', 'human_select', ...Object.keys(JS_PRESETS).map((k) => 'js:' + k)].map((t) => h('option', { value: t }, t.startsWith('js:') ? `JavaScript: ${JS_PRESETS[t.slice(3)].title}` : NODE_TYPES[t].label)))),
    );
  }

  if (n.type === 'llm') {
    // human specify -> node_prompt; tool_1 extract -> input_handles; tool_1 modify -> chain_2
    const chips = h('div', {});
    const drawChips = () => chips.replaceChildren(h('span', { class: 'muted small' }, 'Input handles: '), ...(extractHandles(n.prompt).length ? extractHandles(n.prompt).map((x) => h('span', { class: 'chip' }, x)) : [h('span', { class: 'muted small' }, 'none, add {{name}} to the prompt')]));
    drawChips();
    const promptEl = h('textarea', { id: 'node-prompt', rows: 8, value: n.prompt, placeholder: 'Write the prompt. Use {{name}} for inputs.' });
    promptEl.addEventListener('input', () => {
      n.prompt = promptEl.value;
      applySync(n);
      drawChips();
      renderTestFields();
      changed();
    });
    parts.push(
      ...field('Prompt (node_prompt)', promptEl), chips,
      ...field('Categories (classifier: one label per line; empty = free text)', h('textarea', { rows: 3, value: (n.categories || []).join('\n'), oninput: (e) => { n.categories = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean); save(); } })),
      h('div', { class: 'row' },
        h('div', { style: { flex: 1 } }, ...field('Samples', h('input', { type: 'number', min: 1, max: 8, value: n.samples || 1, oninput: (e) => { n.samples = Number(e.target.value) || 1; save(); } }))),
        h('div', { style: { flex: 2 } }, h('label', {}, 'List inputs'), h('label', { style: { fontWeight: 400 } }, h('input', { type: 'checkbox', style: { width: 'auto' }, checked: n.map !== false, onchange: (e) => { n.map = e.target.checked; save(); } }), ' run once per item')),
      ),
    );
  }
  if (n.type === 'filter') {
    parts.push(...field('Allowed labels (one per line): the value passes only if its label is listed', h('textarea', { rows: 3, value: (n.allowed || []).join('\n'), oninput: (e) => { n.allowed = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean); save(); } })));
  }
  if (n.type === 'js') {
    parts.push(
      ...field('Input names (comma separated)', h('input', { value: (n.inputs || []).join(', '), onchange: (e) => {
        n.inputs = e.target.value.split(',').map((s) => s.trim()).filter(Boolean);
        applySync(n); changed(); renderInspector();
      } })),
      ...field('Function body: receives inputs, helpers.splitList, helpers.asText', h('textarea', { rows: 8, value: n.code, oninput: (e) => { n.code = e.target.value; save(); } })),
    );
  }
  if (n.type === 'api') parts.push(h('p', { class: 'muted small' }, 'Music search service. Input: a query record {"q": "...", "maxResults": 5}. Output: a list of {title, artist, url}. Uses the YouTube Data API if YOUTUBE_API_KEY is set, otherwise the iTunes Search API.'));
  if (n.type === 'toxicity') parts.push(h('p', { class: 'muted small' }, 'model_2: labels text as toxic or non_toxic. Lists are labelled item by item.'));
  if (n.type === 'human_select') parts.push(h('p', { class: 'muted small' }, 'Pauses the run and asks you to pick one item from the incoming list.'));
  if (n.type === 'input') parts.push(h('p', { class: 'muted small' }, 'Emits the chain input given in the run panel.'));

  if (!['input', 'output', 'human_select'].includes(n.type)) parts.push(renderTestPanel(n));
  parts.push(h('hr'), h('button', { class: 'danger', onclick: () => deleteNode(n.id) }, 'Delete node'));
  root.replaceChildren(...parts);
  renderTestFields();
}

/** tool_1 extract + tool_1 modify: input_handles synced into the chain (chain_1 -> chain_2). */
function applySync(n) {
  const next = syncHandles(state.chain, n.id);
  n.inputs = next.nodes.find((x) => x.id === n.id).inputs;
  state.chain.edges = next.edges;
}

function convertPlaceholder(n, choice) {
  if (!choice) return;
  const [type, preset] = choice.split(':');
  const fresh = makeNode(type, preset ? { title: JS_PRESETS[preset].title, inputs: [...JS_PRESETS[preset].inputs], code: JS_PRESETS[preset].code } : {});
  const keep = { id: n.id, x: n.x, y: n.y, title: n.description ? n.title : fresh.title, breakpoint: n.breakpoint };
  if (type === 'llm' && n.description) fresh.prompt = `${n.description}\n\n{{input}}`;
  const idx = state.chain.nodes.findIndex((x) => x.id === n.id);
  state.chain.nodes[idx] = { ...fresh, ...keep };
  // Reconnect the old single input to the new first handle.
  const handles = handlesOf(state.chain.nodes[idx]);
  state.chain.edges = state.chain.edges.map((e) => (e.to === n.id && e.toHandle === 'in' && handles[0] ? { ...e, toHandle: handles[0] } : e)).filter((e) => e.to !== n.id || handles.includes(e.toHandle));
  save(); renderCanvas(); renderInspector();
}

// Process 3: test and refine an individual node.
function renderTestPanel(n) {
  return h('div', { class: 'box', id: 'test-panel' },
    h('h3', {}, '3 · Test this node'),
    h('div', { id: 'test-fields' }),
    h('div', { class: 'row', style: { marginTop: '6px' } },
      h('button', { class: 'primary', id: 'run-test', disabled: state.testing[n.id], onclick: () => runTest(n) }, state.testing[n.id] ? 'Testing…' : (n.testHistory?.length ? 'Test again' : 'Run test')),
      h('span', { class: 'muted small' }, 'Text, or a JSON list [..] to test list inputs'),
    ),
    h('div', { id: 'test-history' }, ...renderRounds(n)),
  );
}

function renderTestFields() {
  const n = nodeById(state.selectedNodeId);
  const box = document.getElementById('test-fields');
  if (!n || !box) return;
  const draft = (state.testDrafts[n.id] ||= {});
  const handles = handlesOf(n);
  const fields = handles.map((hn) => [h('label', {}, `test input · ${hn}`), h('textarea', { rows: 2, value: draft[hn] || '', oninput: (e) => { draft[hn] = e.target.value; updateFilled(); } })]);
  const filled = h('pre', { id: 'filled-preview', class: 'small', style: { whiteSpace: 'pre-wrap', background: '#f8fafc', padding: '6px', borderRadius: '4px', maxHeight: '140px', overflow: 'auto' } });
  const updateFilled = () => { filled.textContent = n.type === 'llm' ? fillTemplate(n.prompt, draft) : ''; };
  updateFilled();
  box.replaceChildren(...fields.flat(), ...(n.type === 'llm' ? [h('label', {}, 'Filled prompt (sent to model_1)'), filled] : []));
  if (!handles.length) box.prepend(h('p', { class: 'muted small' }, 'This node has no inputs.'));
}

function renderRounds(n) {
  return (n.testHistory || []).slice().reverse().map((r, idx, arr) => {
    const fb = (r.feedback ||= { verdict: null, note: '' });
    const setVerdict = (v) => { fb.verdict = fb.verdict === v ? null : v; save(); renderInspector(); };
    return h('div', { class: 'round' },
      h('div', { class: 'row' }, h('strong', {}, `Round ${arr.length - idx}`), h('span', { class: 'muted small' }, `${new Date(r.at).toLocaleTimeString()} · ${r.ms} ms`)),
      r.prompt != null ? h('details', {}, h('summary', { class: 'small muted' }, 'prompt used'), h('pre', {}, r.filled_prompt || r.prompt)) : null,
      r.error ? h('div', { class: 'err' }, r.error) : h('pre', {}, r.skipped ? '(value blocked by filter)' : asText(r.output)),
      h('div', { class: 'row verdict' },
        h('button', { class: `small ${fb.verdict === 'good' ? 'on' : ''}`, onclick: () => setVerdict('good') }, '👍 as intended'),
        h('button', { class: `small ${fb.verdict === 'bad' ? 'on' : ''}`, onclick: () => setVerdict('bad') }, '👎 needs work'),
      ),
      h('textarea', { rows: 2, placeholder: 'Your judgement: what is wrong or right?', value: fb.note, oninput: (e) => { fb.note = e.target.value; save(); } }),
      idx === 0 && n.type === 'llm' ? h('button', { class: 'small', style: { marginTop: '4px' }, onclick: () => { const p = document.getElementById('node-prompt'); p.focus(); p.scrollIntoView({ block: 'center' }); } }, '✎ Revise prompt, then test again') : null,
    );
  });
}

async function runTest(n) {
  state.testing[n.id] = true;
  renderInspector();
  const inputs = { ...(state.testDrafts[n.id] || {}) };
  const res = await api('/api/test-node', { method: 'POST', body: { node: n, inputs, chainInput: state.chainInput } }).catch((e) => ({ error: String(e) }));
  const live = nodeById(n.id);
  if (live) (live.testHistory ||= []).push({ id: newId('t'), at: Date.now(), prompt: n.prompt ?? null, inputs, ...res });
  state.testing[n.id] = false;
  save();
  if (state.selectedNodeId === n.id) renderInspector();
}

// ---------- run panel: process 4 (execute + inspect) and process 5 (breakpoint debugging) ----------
async function streamRun(payload, run) {
  const res = await fetch('/api/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const byNode = Object.fromEntries((run.trace || []).map((e) => [e.nodeId, e]));
  let order;
  try { order = topoOrder(state.chain); } catch { order = state.chain.nodes.map((n) => n.id); }
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const ev = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (ev.type === 'start') state.running.add(ev.nodeId);
      if (ev.type === 'node') {
        state.running.delete(ev.entry.nodeId);
        // When continuing a paused run, reused nodes keep their original entries.
        if (!(ev.entry.status === 'cached' && byNode[ev.entry.nodeId])) byNode[ev.entry.nodeId] = ev.entry;
        run.trace = order.filter((id) => byNode[id]).map((id) => byNode[id]);
      }
      if (ev.type === 'done') { run.trace = order.filter((id) => byNode[id]).map((id) => byNode[id]); run.outputs = ev.result.outputs; run.status = ev.result.status; }
      if (ev.type === 'error') { run.status = 'error'; run.error = ev.error; }
      renderCanvas();
      renderRunPanel();
    }
  }
  state.running.clear();
}

async function runChain() {
  if (state.busy) return;
  state.chain.lastInput = state.chainInput;
  save();
  const run = { id: newId('run'), chainId: state.chain.id, input: state.chainInput, startedAt: Date.now(), status: 'running', trace: [], outputs: [], feedback: { note: '', suspectNodeId: '' } };
  state.runs.push(run);
  state.runId = run.id;
  state.debugRunId = null;
  state.busy = true;
  renderAll();
  await streamRun({ chain: state.chain, input: run.input }, run);
  state.busy = false;
  await api('/api/runs', { method: 'POST', body: run });
  renderCanvas(); renderRunPanel();
}

/** Continue a paused run (breakpoint or human select) in place. */
async function continueRun(nodeId, value) {
  const run = state.runs.find((r) => r.id === state.runId);
  state.busy = true;
  run.status = 'running';
  renderRunPanel();
  const keep = Object.fromEntries(run.trace.filter((e) => e.status === 'edited').map((e) => [e.nodeId, e.output]));
  await streamRun({ chain: state.chain, input: run.input, resume: { trace: run.trace, overrides: { ...keep, [nodeId]: value } } }, run);
  state.busy = false;
  await api('/api/runs', { method: 'POST', body: run });
  renderCanvas(); renderRunPanel();
}

/** Process 5: rerun downstream nodes from an edited intermediate output, kept beside the original run. */
async function debugFrom(nodeId, value) {
  const base = state.runs.find((r) => r.id === state.runId);
  const dbg = { id: newId('run'), chainId: state.chain.id, parentRunId: base.id, input: base.input, startedAt: Date.now(), status: 'running', edited: { nodeId, value }, trace: [], outputs: [] };
  state.runs.push(dbg);
  state.debugRunId = dbg.id;
  state.busy = true;
  state.editing = null;
  renderRunPanel();
  await streamRun({ chain: state.chain, input: base.input, resume: { trace: base.trace, overrides: { [nodeId]: value } } }, dbg);
  state.busy = false;
  await api('/api/runs', { method: 'POST', body: dbg });
  renderCanvas(); renderRunPanel();
}

function parseEdited(text, original) {
  if (typeof original === 'string' || original == null) return text;
  return JSON.parse(text);
}

function renderRunPanel() {
  const root = $('#run-panel');
  const run = state.runs.find((r) => r.id === state.runId);
  const dbg = state.runs.find((r) => r.id === state.debugRunId);
  const baseRuns = state.runs.filter((r) => !r.parentRunId);

  const top = h('div', { class: 'run-top' },
    h('div', {},
      h('h3', {}, '4 · Run the chain'),
      h('textarea', { rows: 2, placeholder: 'Chain input (e.g. a user message)', value: state.chainInput, oninput: (e) => { state.chainInput = e.target.value; } }),
    ),
    h('div', { style: { paddingTop: '22px', display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('button', { class: 'primary', disabled: state.busy, onclick: runChain }, state.busy ? 'Running…' : '▶ Run chain'),
      baseRuns.length ? h('select', { title: 'Earlier runs', onchange: (e) => { state.runId = e.target.value; state.debugRunId = null; renderCanvas(); renderRunPanel(); } },
        ...baseRuns.slice().reverse().map((r) => h('option', { value: r.id, selected: r.id === state.runId }, `${new Date(r.startedAt).toLocaleTimeString()} · ${preview(r.input, 24)}`))) : null,
    ),
  );
  if (!run) return root.replaceChildren(top, h('p', { class: 'muted' }, 'No runs yet. Enter an input and run the chain to see each node\'s output.'));

  const outputs = run.outputs?.length
    ? h('div', { class: 'outputs' }, h('strong', {}, 'Chain output: '), run.outputs.map((o) => asText(o.value)).join('\n\n'))
    : h('div', { class: 'outputs empty' }, run.status === 'running' ? 'Running…' : run.status === 'paused' ? 'Paused: see below' : run.error ? `Error: ${run.error}` : 'No output: every branch stopped or failed. Check the trace.');

  // Pauses that need the designer
  const pauses = (run.trace || []).filter((e) => e.status === 'awaiting' || e.status === 'paused').map((e) => {
    if (e.status === 'awaiting') {
      return h('div', { class: 'box' },
        h('strong', {}, `${e.title}: pick one`),
        h('div', { class: 'options' }, ...e.options.map((o) => h('div', { class: 'option' }, asText(o), h('div', {}, h('button', { class: 'small primary', style: { marginTop: '6px' }, disabled: state.busy, onclick: () => continueRun(e.nodeId, o) }, 'Use this one'))))),
      );
    }
    const text = typeof e.output === 'string' ? e.output : JSON.stringify(e.output, null, 2);
    const ta = h('textarea', { rows: 4, value: text });
    return h('div', { class: 'box debug' },
      h('strong', {}, `Breakpoint at ${e.title}`), h('span', { class: 'muted small' }, ': edit the output if needed, then continue'),
      ta,
      h('button', { class: 'small primary', style: { marginTop: '4px' }, disabled: state.busy, onclick: () => { try { continueRun(e.nodeId, parseEdited(ta.value, e.output)); } catch (err) { alert('Invalid JSON: ' + err.message); } } }, 'Continue'),
    );
  });

  const traceTable = (r, editable) => h('table', { class: 'trace' },
    h('tr', {}, h('th', {}, 'node'), h('th', {}, 'status'), h('th', {}, 'inputs'), h('th', {}, 'output'), h('th', {}, 'log'), editable ? h('th', {}, '') : null),
    ...(r.trace || []).filter((e) => editable || e.status !== 'cached').map((e) => {
      const isEditing = editable && state.editing?.nodeId === e.nodeId;
      const outCell = isEditing
        ? h('td', { class: 'val' },
          (() => { const ta = h('textarea', { rows: 5, value: state.editing.text, oninput: (ev) => { state.editing.text = ev.target.value; } }); setTimeout(() => ta.focus()); return ta; })(),
          h('div', { class: 'row' },
            h('button', { class: 'small primary', disabled: state.busy, onclick: () => { try { debugFrom(e.nodeId, parseEdited(state.editing.text, e.output)); } catch (err) { alert('Invalid JSON: ' + err.message); } } }, '▶ Run downstream'),
            h('button', { class: 'small', onclick: () => { state.editing = null; renderRunPanel(); } }, 'Cancel')))
        : h('td', { class: 'val' }, e.skipped ? '—' : e.status === 'awaiting' ? `${e.options.length} options` : preview(e.output, 600));
      return h('tr', { class: state.selectedNodeId === e.nodeId ? 'focus' : '', onclick: (ev) => { if (ev.target.closest('button, textarea')) return; state.selectedNodeId = e.nodeId; renderCanvas(); renderInspector(); } },
        h('td', {}, e.title),
        h('td', {}, h('span', { class: `status ${e.status}` }, e.status), e.ms != null ? h('div', { class: 'muted small' }, `${e.ms} ms`) : null),
        h('td', { class: 'val' }, Object.entries(e.inputs || {}).map(([k, v]) => `${k}: ${preview(v, 120)}`).join('\n')),
        outCell,
        h('td', { class: 'small' }, (e.logs || []).join('\n')),
        editable ? h('td', {}, ['done', 'cached', 'edited'].includes(e.status) && !e.skipped && !isEditing
          ? h('button', { class: 'small', title: 'Process 5: edit this intermediate output and rerun only the nodes after it', disabled: state.busy, onclick: () => { state.editing = { nodeId: e.nodeId, text: typeof e.output === 'string' ? e.output : JSON.stringify(e.output, null, 2) }; renderRunPanel(); } }, '✎ Edit & rerun after')
          : null) : null,
      );
    }),
  );

  // Process 4: human evaluate -> chain_feedback
  run.feedback ||= { note: '', suspectNodeId: '' };
  const feedback = h('div', { class: 'box' },
    h('h3', {}, 'Your assessment of this run'),
    h('div', { class: 'row' },
      h('textarea', { rows: 2, placeholder: 'What went wrong or right, and where?', value: run.feedback.note, oninput: (e) => { run.feedback.note = e.target.value; saveRunSoon(run); } }),
      h('select', { style: { width: '200px' }, onchange: (e) => { run.feedback.suspectNodeId = e.target.value; saveRunSoon(run); } },
        h('option', { value: '' }, 'Suspect node: none'),
        ...state.chain.nodes.map((n) => h('option', { value: n.id, selected: run.feedback.suspectNodeId === n.id }, n.title))),
    ),
  );

  const debugBox = dbg ? h('div', { class: 'box debug' },
    h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, `5 · Downstream rerun from “${nodeById(dbg.edited.nodeId)?.title || dbg.edited.nodeId}”`), h('span', { class: 'spacer' }),
      h('button', { class: 'small', onclick: () => { state.debugRunId = null; renderCanvas(); renderRunPanel(); } }, 'Close')),
    h('div', { class: 'compare' },
      h('div', {}, h('strong', {}, 'Original output\n'), run.outputs?.map((o) => asText(o.value)).join('\n\n') || '—'),
      h('div', {}, h('strong', {}, dbg.status === 'running' ? 'Downstream output (running…)\n' : 'Downstream output\n'), dbg.outputs?.map((o) => asText(o.value)).join('\n\n') || (dbg.status === 'running' ? '' : '—')),
    ),
    h('div', { class: 'muted small', style: { marginTop: '6px' } }, 'Downstream trace (only the nodes that ran again):'),
    traceTable(dbg, false),
    state.runs.filter((r) => r.parentRunId === run.id).length > 1
      ? h('details', {}, h('summary', { class: 'small' }, 'Earlier downstream reruns'),
        ...state.runs.filter((r) => r.parentRunId === run.id && r.id !== dbg.id).map((r) => h('div', { class: 'small', style: { cursor: 'pointer' }, onclick: () => { state.debugRunId = r.id; renderCanvas(); renderRunPanel(); } }, `${new Date(r.startedAt).toLocaleTimeString()} · ${nodeById(r.edited.nodeId)?.title}: ${preview(r.outputs?.map((o) => asText(o.value)).join(' | '), 80)}`)))
      : null,
  ) : null;

  root.replaceChildren(top, outputs, ...pauses, debugBox, h('h3', { style: { marginTop: '10px' } }, 'Execution trace'), traceTable(run, true), run.status !== 'running' ? feedback : null);
}

let runSaveTimer;
function saveRunSoon(run) {
  clearTimeout(runSaveTimer);
  runSaveTimer = setTimeout(() => api('/api/runs', { method: 'POST', body: run }), 500);
}

loadChainList();
