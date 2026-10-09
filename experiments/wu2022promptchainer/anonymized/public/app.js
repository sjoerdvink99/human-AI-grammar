// System X front end. Identifiers in comments refer to design.json (r1…r51).
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
};
const api = async (method, path, body) => {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const uid = (p) => `${p}${Math.random().toString(36).slice(2, 7)}`;

// ---------------- Node catalogue (mirrors server/chain.js) ----------------
const KIND = { llm: 'llm', input: 'io', output: 'io', humanSelect: 'human' };
const kindOf = (t) => KIND[t] || 'tool';
const TYPE_TITLE = { input: 'input', llm: 'llm', split: 'split', join: 'join', filter: 'filter', toQuery: 'to query', api: 'country DB', humanSelect: 'human select', format: 'format', output: 'output' };
const FIXED_PORTS = { input: [], split: ['text'], join: ['items'], filter: ['items', 'labels'], toQuery: ['items'], api: ['query'], humanSelect: ['options'], format: ['text'], output: ['value'] };

// Process 2 — tool_1 extract: prompt r4 -> variables record r5 (same regex as server)
function extractVariables(prompt) {
  const vars = [];
  const re = /\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g;
  let m;
  while ((m = re.exec(prompt))) if (!vars.includes(m[1])) vars.push(m[1]);
  return { vars };
}
function portsOf(node) {
  return node.type === 'llm' ? extractVariables(node.config.prompt || '').vars : FIXED_PORTS[node.type] || [];
}
// Process 2 — tool_1 modify: r3_1 + r5 -> r3_2 (ports follow the prompt; dangling links removed)
function applyPorts(nodeId) {
  const node = byId(nodeId);
  const ports = portsOf(node);
  state.chain.edges = state.chain.edges.filter((e) => e.to !== nodeId || ports.includes(e.port));
  if (node.config.each && !ports.includes(node.config.each)) node.config.each = '';
}
// Process 3 — tool_1 compose: r4 + r6 -> r7 (preview; the server builds the exact prompt sent)
function valueToText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x, i) => `${i + 1}. ${valueToText(x)}`).join('\n');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ');
  return String(v);
}
const composePrompt = (tpl, inputs) => tpl.replace(/\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g, (_, k) => valueToText(inputs[k]));

// ---------------- State ----------------
const saved = JSON.parse(localStorage.getItem('systemx') || 'null');
const state = {
  chain: saved?.chain || { nodes: [], edges: [] }, // r3
  plan: saved?.plan || { task: '', subtasks: [] }, // r1, r2*
  tests: saved?.tests || {}, // per node: { inputs (r6), history: [{inputs, filled (r7), output (r8), rating, note (r9)}] }
  chainInput: saved?.chainInput || '', // r10
  templateId: saved?.templateId || '',
  selected: null,
  runs: [], // r12/r16 run records (history, newest first)
  runId: null,
  drafts: {}, // r13_2 edits keyed by `${runId}:${nodeId}`
};
const persist = () => localStorage.setItem('systemx', JSON.stringify({ chain: state.chain, plan: state.plan, tests: state.tests, chainInput: state.chainInput, templateId: state.templateId }));
const byId = (id) => state.chain.nodes.find((n) => n.id === id);
const currentRun = () => state.runs.find((r) => r.id === state.runId);

function newNode(type, extra = {}) {
  const node = { id: uid('n'), type, label: extra.label || TYPE_TITLE[type], config: {}, x: 60, y: 60, rep: '' };
  if (type === 'llm') node.config = { mode: extra.mode || 'generate', role: 'model_1', prompt: extra.prompt || '{{input}}', categories: extra.mode === 'classify' ? ['yes', 'no'] : [], count: 1, each: '' };
  if (type === 'split') node.config = { by: 'line' };
  if (type === 'join') node.config = { separator: '\\n\\n', template: '{{item}}' };
  if (type === 'filter') node.config = { keep: '', fallback: '' };
  if (type === 'format') node.config = { template: '{{text}}', wordCount: false };
  return node;
}

// ---------------- Process 1: plan (human decompose / human compose) ----------------
const STEP_KINDS = [
  ['llm:generate', 'LLM generate'], ['llm:classify', 'LLM classify'], ['llm:extract', 'LLM extract'], ['llm:expand', 'LLM expand'],
  ['split', 'Split'], ['join', 'Join'], ['filter', 'Filter'], ['format', 'Format'], ['humanSelect', 'Human select'],
];
function renderPlan() {
  $('#taskInput').value = state.plan.task;
  const list = $('#subtaskList');
  list.replaceChildren(
    ...state.plan.subtasks.map((st, i) =>
      h('li', {},
        h('div', { class: 'row' },
          h('input', { type: 'text', value: st.text, placeholder: `Step ${i + 1}…`, oninput: (e) => { st.text = e.target.value; persist(); } }),
          h('button', { class: 'small', title: 'Remove', onclick: () => { state.plan.subtasks.splice(i, 1); persist(); renderPlan(); } }, '×')),
        h('div', { class: 'row' },
          h('select', { onchange: (e) => { st.kind = e.target.value; persist(); } },
            STEP_KINDS.map(([v, l]) => h('option', { value: v, selected: st.kind === v }, l))),
          i > 0 && h('button', { class: 'small', title: 'Move up', onclick: () => { [state.plan.subtasks[i - 1], state.plan.subtasks[i]] = [state.plan.subtasks[i], state.plan.subtasks[i - 1]]; persist(); renderPlan(); } }, '↑')),
      ),
    ),
  );
  if (!state.plan.subtasks.length) list.append(h('p', { class: 'hint' }, 'No subtasks yet.'));
}
$('#taskInput').addEventListener('input', (e) => { state.plan.task = e.target.value; persist(); });
$('#addSubtaskBtn').onclick = () => { state.plan.subtasks.push({ text: '', kind: 'llm:generate' }); persist(); renderPlan(); $('#subtaskList li:last-child input')?.focus(); };
$('#composeBtn').onclick = () => {
  const steps = state.plan.subtasks.filter((s) => s.text.trim());
  if (!steps.length) return alert('Add at least one subtask first.');
  if (state.chain.nodes.length && !confirm('Replace the current chain on the canvas?')) return;
  const nodes = [newNode('input', { label: 'Task input' })];
  for (const st of steps) {
    const [type, mode] = st.kind.split(':');
    const node = newNode(type, { label: st.text.slice(0, 40), mode, prompt: `Overall task: ${state.plan.task || '(unspecified)'}\nThis step: ${st.text}\n\nInput:\n{{input}}` });
    node.rep = '';
    nodes.push(node);
  }
  nodes.push(newNode('output', { label: 'Result' }));
  const edges = [];
  for (let i = 1; i < nodes.length; i++) {
    const port = portsOf(nodes[i])[0];
    if (port) edges.push({ id: uid('e'), from: nodes[i - 1].id, to: nodes[i].id, port });
  }
  state.chain = { nodes, edges };
  state.templateId = '';
  state.selected = null;
  autoLayout();
  persist();
  renderAll();
};

// ---------------- Canvas (r3 artifact graph) ----------------
function autoLayout() {
  const { nodes, edges } = state.chain;
  const depth = {};
  const visit = (id, seen = new Set()) => {
    if (id in depth) return depth[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    const ins = edges.filter((e) => e.to === id);
    return (depth[id] = ins.length ? Math.max(...ins.map((e) => visit(e.from, seen) + 1)) : 0);
  };
  nodes.forEach((n) => visit(n.id));
  // wrap long chains into bands of columns that fit the canvas width
  const cols = Math.max(2, Math.floor((canvas.clientWidth - 40) / 225));
  const perDepth = {};
  nodes.forEach((n) => (perDepth[depth[n.id]] = (perDepth[depth[n.id]] || 0) + 1));
  const bandHeight = 150 * Math.max(1, ...Object.values(perDepth)) + 40;
  const rows = {};
  for (const n of nodes) {
    const d = depth[n.id];
    rows[d] = (rows[d] || 0) + 1;
    n.x = 30 + (d % cols) * 225;
    n.y = 24 + Math.floor(d / cols) * bandHeight + (rows[d] - 1) * 150;
  }
}

const canvas = $('#canvas');
let drag = null; // {type:'move'|'link', ...}

function nodeStatus(id) {
  const r = currentRun();
  return r?.nodes?.[id];
}
function shortVal(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return `[${v.length}] ` + v.map((x) => (typeof x === 'object' ? x.name || x.query || JSON.stringify(x) : x)).join(' · ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function renderCanvas() {
  const wrap = $('#nodes');
  wrap.replaceChildren();
  for (const n of state.chain.nodes) {
    const st = nodeStatus(n.id);
    const cfg = n.config;
    const sub = n.type === 'llm' ? `${cfg.mode}${cfg.each ? ` each ${cfg.each}` : ''}${cfg.count > 1 ? ` ×${cfg.count}` : ''} · ${cfg.role}` : TYPE_TITLE[n.type];
    const el = h('div', { class: `node k-${kindOf(n.type)} ${state.selected === n.id ? 'selected' : ''} ${st ? 'st-' + st.status : ''}`, style: `left:${n.x}px;top:${n.y}px`, 'data-id': n.id },
      h('div', { class: 'head', onmousedown: (e) => startMove(e, n) }, h('span', { class: 't', title: n.label }, n.label), n.rep && h('span', { class: 'rep' }, n.rep)),
      h('div', { class: 'meta' }, h('span', {}, sub), st && h('span', { class: `status s-${st.status}` }, st.status === 'running' ? h('span', { class: 'spinner' }) : st.status)),
      h('div', { class: 'ports' },
        portsOf(n).map((p) => h('div', { class: 'port-in', 'data-port': p }, h('span', { class: 'dot', 'data-node': n.id, 'data-port': p }), p)),
        n.type !== 'output' && h('span', { class: 'port-out', title: 'Drag to connect', onmousedown: (e) => startLink(e, n) })),
      st && (st.output !== undefined || st.error) && h('div', { class: 'preview' + (st.error ? ' err' : '') }, st.error || shortVal(st.output)),
    );
    el.addEventListener('mousedown', () => select(n.id));
    wrap.append(el);
  }
  renderEdges();
}
function portPos(nodeId, port) {
  const base = canvas.getBoundingClientRect();
  const sel = port == null ? `.node[data-id="${nodeId}"] .port-out` : `.node[data-id="${nodeId}"] .dot[data-port="${port}"]`;
  const el = $(sel, canvas);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left - base.left + canvas.scrollLeft + r.width / 2, y: r.top - base.top + canvas.scrollTop + r.height / 2 };
}
const curve = (a, b) => `M${a.x},${a.y} C${a.x + 60},${a.y} ${b.x - 60},${b.y} ${b.x},${b.y}`;
function renderEdges(tmp) {
  const svg = $('#edges');
  const w = Math.max(canvas.scrollWidth, ...state.chain.nodes.map((n) => n.x + 260));
  const ht = Math.max(canvas.scrollHeight, ...state.chain.nodes.map((n) => n.y + 220));
  svg.setAttribute('width', w); svg.setAttribute('height', ht);
  $('#nodes').style.cssText = `position:relative;width:${w}px;height:${ht}px`;
  let s = '';
  for (const e of state.chain.edges) {
    const a = portPos(e.from), b = portPos(e.to, e.port);
    if (a && b) s += `<path data-edge="${e.id}" d="${curve(a, b)}"><title>${e.port} — click to remove</title></path>`;
  }
  if (tmp) s += `<path class="drag" d="${curve(tmp.a, tmp.b)}"/>`;
  svg.innerHTML = s;
}
$('#edges').addEventListener('click', (e) => {
  const id = e.target.getAttribute?.('data-edge');
  if (!id) return;
  state.chain.edges = state.chain.edges.filter((x) => x.id !== id);
  persist(); renderCanvas();
});
function startMove(e, n) {
  e.preventDefault();
  drag = { type: 'move', n, dx: e.clientX - n.x, dy: e.clientY - n.y };
}
function startLink(e, n) {
  e.preventDefault(); e.stopPropagation();
  drag = { type: 'link', from: n.id, a: portPos(n.id) };
}
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  if (drag.type === 'move') {
    drag.n.x = Math.max(0, e.clientX - drag.dx);
    drag.n.y = Math.max(0, e.clientY - drag.dy);
    const el = $(`.node[data-id="${drag.n.id}"]`);
    el.style.left = drag.n.x + 'px'; el.style.top = drag.n.y + 'px';
    renderEdges();
  } else {
    const base = canvas.getBoundingClientRect();
    renderEdges({ a: drag.a, b: { x: e.clientX - base.left + canvas.scrollLeft, y: e.clientY - base.top + canvas.scrollTop } });
  }
});
window.addEventListener('mouseup', (e) => {
  if (!drag) return;
  if (drag.type === 'link') {
    const dot = e.target.closest?.('.dot');
    if (dot && dot.dataset.node !== drag.from) {
      const to = dot.dataset.node, port = dot.dataset.port;
      const edges = state.chain.edges.filter((x) => !(x.to === to && x.port === port));
      edges.push({ id: uid('e'), from: drag.from, to, port });
      const prev = state.chain.edges;
      state.chain.edges = edges;
      if (hasCycle()) { state.chain.edges = prev; alert('That link would create a cycle.'); }
    }
  }
  drag = null;
  persist(); renderCanvas();
});
function hasCycle() {
  const { nodes, edges } = state.chain;
  const indeg = Object.fromEntries(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => indeg[e.to]++);
  const q = nodes.filter((n) => !indeg[n.id]).map((n) => n.id);
  let seen = 0;
  while (q.length) { const id = q.shift(); seen++; edges.filter((e) => e.from === id).forEach((e) => { if (!--indeg[e.to]) q.push(e.to); }); }
  return seen !== nodes.length;
}
function select(id) {
  if (state.selected === id) return;
  state.selected = id;
  $('#deleteBtn').disabled = !id;
  document.querySelectorAll('.node').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
  renderInspector();
}
canvas.addEventListener('mousedown', (e) => { if (e.target === canvas || e.target.id === 'nodes' || e.target.id === 'edges') select(null); });
$('#addNodeSelect').onchange = (e) => {
  const v = e.target.value;
  if (!v) return;
  const [type, mode] = v.split(':');
  const n = newNode(type, { mode, label: mode ? `LLM ${mode}` : undefined });
  n.x = canvas.scrollLeft + 40 + Math.random() * 80; n.y = canvas.scrollTop + 30 + Math.random() * 60;
  state.chain.nodes.push(n);
  e.target.value = '';
  persist(); renderCanvas(); select(n.id);
};
$('#layoutBtn').onclick = () => { autoLayout(); persist(); renderCanvas(); };
$('#deleteBtn').onclick = () => {
  const id = state.selected;
  if (!id) return;
  state.chain.nodes = state.chain.nodes.filter((n) => n.id !== id);
  state.chain.edges = state.chain.edges.filter((e) => e.from !== id && e.to !== id);
  state.selected = null;
  persist(); renderAll();
};
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) $('#deleteBtn').click();
});

// ---------------- Inspector: process 2 (specify prompt) and process 3 (unit test) ----------------
function renderInspector() {
  const body = $('#inspectorBody');
  const n = byId(state.selected);
  if (!n) { body.className = 'hint'; body.replaceChildren('Select a node on the canvas.'); return; }
  body.className = '';
  const cfg = n.config;
  const changed = (rerenderInspector = false) => { persist(); renderCanvas(); if (rerenderInspector) renderInspector(); };
  const parts = [
    h('label', { class: 'field' }, 'Label', h('input', { type: 'text', value: n.label, oninput: (e) => { n.label = e.target.value; changed(); } })),
    h('div', { class: 'hint' }, `Type: ${TYPE_TITLE[n.type]}`, n.rep ? ' · produces ' : '', n.rep && h('span', { class: 'rep' }, n.rep)),
  ];
  if (n.type === 'llm') {
    const varsBox = h('div', {});
    const renderVars = () => {
      const rec = extractVariables(cfg.prompt); // r5
      varsBox.replaceChildren(
        h('div', { class: 'hint' }, 'Inputs extracted from the prompt ', h('span', { class: 'rep' }, 'r5'), ' — these become the node\'s input ports:'),
        h('div', { class: 'chips' }, rec.vars.length ? rec.vars.map((v) => h('span', { class: 'chip' }, `{{${v}}}`)) : h('span', { class: 'hint' }, 'none — write {{name}} in the prompt')),
        h('label', { class: 'field', style: 'margin-top:8px' }, 'Run once per item of input',
          h('select', { onchange: (e) => { cfg.each = e.target.value; changed(); renderTestInputs(); } },
            h('option', { value: '' }, '— no, run once —'), rec.vars.map((v) => h('option', { value: v, selected: cfg.each === v }, v)))),
      );
    };
    renderVars();
    parts.push(
      h('div', { class: 'row' },
        h('label', { class: 'field grow' }, 'Operation', h('select', { onchange: (e) => { cfg.mode = e.target.value; if (cfg.mode === 'classify' && !cfg.categories?.length) cfg.categories = ['yes', 'no']; changed(true); } },
          ['generate', 'classify', 'extract', 'expand'].map((m) => h('option', { value: m, selected: cfg.mode === m }, m)))),
        h('label', { class: 'field grow' }, 'Model role', h('select', { onchange: (e) => { cfg.role = e.target.value; changed(); } },
          [['model_1', 'model_1 (chain LLM)'], ['model_2', 'model_2 (judge)']].map(([v, l]) => h('option', { value: v, selected: cfg.role === v }, l))))),
      h('label', { class: 'field' }, 'Prompt template ', h('span', { class: 'rep' }, 'r4'),
        h('textarea', { rows: 6, oninput: (e) => { cfg.prompt = e.target.value; applyPorts(n.id); renderVars(); changed(); renderTestInputs(); } }, cfg.prompt)),
      varsBox,
      cfg.mode === 'classify' && h('label', { class: 'field' }, 'Categories (comma-separated) — output must be one of these',
        h('input', { type: 'text', value: (cfg.categories || []).join(', '), onchange: (e) => { cfg.categories = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); changed(); } })),
      cfg.mode === 'generate' && h('label', { class: 'field' }, 'Number of alternatives (>1 returns a list)',
        h('input', { type: 'number', min: 1, max: 6, value: cfg.count || 1, onchange: (e) => { cfg.count = Math.max(1, Math.min(6, +e.target.value || 1)); changed(); } })),
    );
  }
  if (n.type === 'split') parts.push(h('label', { class: 'field' }, 'Split by', h('select', { onchange: (e) => { cfg.by = e.target.value; changed(); } }, ['line', 'sentence', 'paragraph', 'comma'].map((v) => h('option', { value: v, selected: cfg.by === v }, v)))));
  if (n.type === 'join') parts.push(
    h('label', { class: 'field' }, 'Item template ({{item}}, {{index}}, or record fields)', h('input', { type: 'text', value: cfg.template, oninput: (e) => { cfg.template = e.target.value; changed(); } })),
    h('label', { class: 'field' }, 'Separator (\\n = newline)', h('input', { type: 'text', value: cfg.separator, oninput: (e) => { cfg.separator = e.target.value; changed(); } })));
  if (n.type === 'filter') parts.push(
    h('label', { class: 'field' }, 'Keep items whose label is (comma-separated)', h('input', { type: 'text', value: cfg.keep, oninput: (e) => { cfg.keep = e.target.value; changed(); } })),
    h('label', { class: 'field' }, 'Fallback when a single item is rejected', h('input', { type: 'text', value: cfg.fallback || '', oninput: (e) => { cfg.fallback = e.target.value; changed(); } })));
  if (n.type === 'format') parts.push(
    h('label', { class: 'field' }, 'Template ({{text}})', h('textarea', { rows: 3, oninput: (e) => { cfg.template = e.target.value; changed(); } }, cfg.template)),
    h('label', {}, h('input', { type: 'checkbox', checked: !!cfg.wordCount, onchange: (e) => { cfg.wordCount = e.target.checked; changed(); } }), ' append word count'));
  if (n.type === 'humanSelect') parts.push(h('p', { class: 'hint' }, 'During a run the chain pauses here and shows the options in the run panel for you to pick one.'));
  if (n.type === 'api') parts.push(h('p', { class: 'hint' }, 'Looks up {op: "lookup", names: [...]} in a local country database (20 countries).'));
  if (n.type === 'input') parts.push(h('p', { class: 'hint' }, 'Emits the chain input text (r10) from the run panel.'));

  if (n.type === 'llm') parts.push(h('hr'), renderTestPanel(n));
  body.replaceChildren(...parts.filter((x) => x && x !== true));
}

// Process 3 — unit-test one prompt: r4 + r6 -> compose r7 -> model generate~ r8 -> human evaluate r9 -> human modify (loop)
let renderTestInputs = () => {};
function renderTestPanel(n) {
  const t = (state.tests[n.id] ||= { inputs: {}, history: [] });
  const box = h('div', {});
  const inputsBox = h('div', {});
  const filledPre = h('pre', { class: 'filled' });
  const resultBox = h('div', {});
  const runBtn = h('button', { class: 'primary' }, t.history.length ? '↻ Run test again' : '▶ Run test');
  const preview = () => { filledPre.textContent = composePrompt(n.config.prompt, testValues()); };
  const testValues = () => {
    const vals = {};
    for (const v of extractVariables(n.config.prompt).vars) {
      const raw = t.inputs[v] ?? '';
      vals[v] = n.config.each === v ? raw.split('\n').map((s) => s.trim()).filter(Boolean) : raw;
    }
    return vals;
  };
  renderTestInputs = () => {
    const vars = extractVariables(n.config.prompt).vars;
    // prefill from the latest run, if one produced upstream values
    const run = currentRun();
    inputsBox.replaceChildren(...vars.map((v) => {
      if (t.inputs[v] == null && run) {
        const e = state.chain.edges.find((x) => x.to === n.id && x.port === v);
        const up = e && run.nodes[e.from]?.output;
        if (up != null) t.inputs[v] = Array.isArray(up) ? up.map(valueToText).join('\n') : valueToText(up);
      }
      return h('label', { class: 'field' }, h('span', { class: 'chip' }, `{{${v}}}`), n.config.each === v ? h('span', { class: 'hint' }, ' one item per line') : '',
        h('textarea', { rows: 2, oninput: (e) => { t.inputs[v] = e.target.value; persist(); preview(); } }, t.inputs[v] ?? ''));
    }));
    preview();
  };
  const renderHistory = () => {
    resultBox.replaceChildren(...t.history.map((r, i) => {
      const noteEl = h('textarea', { rows: 2, placeholder: 'What is wrong or right with this output?', oninput: (e) => { r.note = e.target.value; persist(); } }, r.note || '');
      return h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('strong', {}, `Round ${t.history.length - i}`), h('span', { class: 'rep' }, 'r8')),
        r.error ? h('div', { class: 'err' }, r.error) : h('div', { class: 'val' }, renderValue(r.output)),
        h('details', {}, h('summary', { class: 'hint' }, 'inputs & prompt sent (r6, r7)'), h('pre', { class: 'filled' }, r.filled)),
        h('div', { class: 'row' }, 'Evaluate ', h('span', { class: 'rep' }, 'r9'),
          h('button', { class: 'small ' + (r.rating === 'up' ? 'on' : ''), onclick: () => { r.rating = r.rating === 'up' ? null : 'up'; persist(); renderHistory(); } }, '👍'),
          h('button', { class: 'small ' + (r.rating === 'down' ? 'on' : ''), onclick: () => { r.rating = r.rating === 'down' ? null : 'down'; persist(); renderHistory(); } }, '👎'),
          i === 0 && h('span', { class: 'hint' }, 'then edit the inputs or prompt above and run again')),
        noteEl,
      );
    }));
  };
  runBtn.onclick = async () => {
    const inputs = testValues();
    runBtn.disabled = true;
    runBtn.replaceChildren(h('span', { class: 'spinner' }), ' generating…');
    const entry = { inputs: { ...t.inputs }, filled: composePrompt(n.config.prompt, inputs), at: Date.now() };
    try {
      const r = await api('POST', '/api/test-node', { node: n, inputs });
      Object.assign(entry, { filled: r.filled, output: r.output });
    } catch (e) {
      entry.error = e.message;
    }
    t.history.unshift(entry);
    persist();
    runBtn.disabled = false;
    runBtn.textContent = '↻ Run test again';
    renderHistory();
  };
  renderTestInputs();
  renderHistory();
  box.append(
    h('h3', {}, 'Test this step ', h('span', { class: 'rep' }, 'r6 → r7 → r8')),
    inputsBox,
    h('div', { class: 'hint' }, 'Prompt that will be sent:'), filledPre,
    runBtn,
    h('div', { class: 'history' }, resultBox),
  );
  return box;
}

// ---------------- Values ----------------
function renderValue(v) {
  if (v == null) return h('span', { class: 'hint' }, '(empty)');
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'object') return renderRecords(v);
    return h('ol', {}, v.map((x) => h('li', {}, typeof x === 'object' ? JSON.stringify(x) : x)));
  }
  if (typeof v === 'object') return renderRecords([v]);
  return String(v);
}
function renderRecords(list) {
  const keys = [...new Set(list.flatMap((o) => Object.keys(o)))];
  return h('table', { class: 'rec' }, h('tr', {}, keys.map((k) => h('th', {}, k))),
    list.map((o) => h('tr', {}, keys.map((k) => h('td', {}, Array.isArray(o[k]) ? o[k].join(', ') : String(o[k] ?? ''))))));
}
// Editable text form of an output (r13) and parsing back into the same shape.
function toEditable(v) {
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join('\n');
  if (typeof v === 'string') return v;
  return JSON.stringify(v, null, 2);
}
function fromEditable(text, original) {
  if (Array.isArray(original) && original.every((x) => typeof x === 'string')) return text.split('\n').map((s) => s.trim()).filter(Boolean);
  if (typeof original === 'string') return text;
  return JSON.parse(text);
}

// ---------------- Processes 4 & 5: run, evaluate, edit an intermediate output, re-run ----------------
$('#chainInput').addEventListener('input', (e) => { state.chainInput = e.target.value; persist(); });
$('#runBtn').onclick = async () => {
  if (!state.chain.nodes.length) return alert('The chain is empty.');
  try {
    const run = await api('POST', '/api/runs', { chain: state.chain, input: state.chainInput });
    trackRun(run);
  } catch (e) { alert(e.message); }
};
function trackRun(run) {
  run.chainNodes = state.chain.nodes.map((n) => ({ id: n.id, label: n.label, rep: n.rep, type: n.type }));
  state.runs.unshift(run);
  state.runId = run.id;
  renderRunHistory();
  renderRun();
  renderCanvas();
  poll(run.id);
}
async function poll(id) {
  while (true) {
    const r = state.runs.find((x) => x.id === id);
    if (!r) return;
    try {
      const fresh = await api('GET', `/api/runs/${id}`);
      Object.assign(r, fresh);
    } catch (e) { r.status = 'error'; r.error = e.message; }
    if (state.runId === id) { renderRun(); renderCanvas(); }
    renderRunHistory();
    if (r.status !== 'running') return;
    await new Promise((res) => setTimeout(res, 900));
  }
}
function renderRunHistory() {
  const sel = $('#runHistory');
  sel.replaceChildren(...(state.runs.length ? state.runs : [null]).map((r, i) => r
    ? h('option', { value: r.id, selected: r.id === state.runId }, `#${state.runs.length - i} ${r.parentId ? '(re-run) ' : ''}${r.status}${r.evaluation?.rating ? ' ' + (r.evaluation.rating === 'up' ? '👍' : '👎') : ''}`)
    : h('option', { value: '' }, 'no runs yet')));
}
$('#runHistory').onchange = (e) => { state.runId = e.target.value; renderRun(); renderCanvas(); };

function renderRun() {
  const view = $('#runView');
  const run = currentRun();
  if (!run) { view.replaceChildren(h('p', { class: 'hint' }, 'Run the chain to see the final output, every intermediate output, and to edit any of them and re-run downstream.')); return; }
  const focus = document.activeElement?.dataset?.draft; // keep typing focus across re-renders
  const nodesMeta = run.chainNodes || state.chain.nodes;
  const parent = run.parentId && state.runs.find((r) => r.id === run.parentId);
  const parts = [];
  parts.push(h('div', { class: 'row between' },
    h('span', {}, 'Run ', h('code', {}, run.id), ' · ', h('span', { class: `status s-${run.status}` }, run.status === 'running' ? h('span', { class: 'spinner' }) : '', ' ', run.status),
      parent ? h('span', { class: 'hint' }, ` · re-run of ${parent.id} after editing “${nodesMeta.find((n) => n.id === run.editedNode)?.label}”`) : ''),
    h('span', { class: 'hint' }, `input: “${String(run.input).slice(0, 60)}”`)));

  // Human select (process 11): the run is paused waiting for a pick
  for (const [id, st] of Object.entries(run.nodes || {})) {
    if (st.status !== 'waiting') continue;
    const meta = nodesMeta.find((n) => n.id === id);
    parts.push(h('div', { class: 'card waiting' },
      h('strong', {}, `${meta?.label || id}: pick one to continue `), h('span', { class: 'rep' }, meta?.rep || ''),
      h('div', { class: 'options' }, st.options.map((o, i) => h('div', { class: 'card' },
        h('div', { class: 'val' }, typeof o === 'string' ? o : JSON.stringify(o)),
        h('button', { class: 'primary small', onclick: async () => { await api('POST', `/api/runs/${run.id}/select`, { nodeId: id, index: i }); poll(run.id); } }, 'Choose this'))))));
  }

  // Final output r11 + evaluation r14
  if (run.status !== 'running') {
    const ev = run.evaluation || {};
    const note = h('textarea', { rows: 2, placeholder: 'Your assessment of this run…' }, ev.note || '');
    const save = async (rating) => { const r = await api('POST', `/api/runs/${run.id}/evaluate`, { rating, note: note.value }); Object.assign(run, r); renderRun(); renderRunHistory(); };
    parts.push(h('div', { class: 'card final' },
      h('div', { class: 'row between' }, h('strong', {}, 'Final output '), h('span', { class: 'rep' }, run.parentId ? 'r15' : 'r11')),
      run.status === 'error' && h('div', { class: 'err' }, run.error || 'One or more steps failed — see the trace below.'),
      h('div', { class: 'val' }, renderValue(run.final)),
      parent && h('details', {}, h('summary', { class: 'hint' }, 'compare with the previous run'), h('div', { class: 'val' }, renderValue(parent.final))),
      h('div', { class: 'row' }, 'Evaluate ', h('span', { class: 'rep' }, 'r14'),
        h('button', { class: 'small ' + (ev.rating === 'up' ? 'on' : ''), onclick: () => save(ev.rating === 'up' ? null : 'up') }, '👍'),
        h('button', { class: 'small ' + (ev.rating === 'down' ? 'on' : ''), onclick: () => save(ev.rating === 'down' ? null : 'down') }, '👎'),
        h('button', { class: 'small', onclick: () => save(ev.rating ?? null) }, 'Save note')),
      note));
  }

  // Trace r12 with editable intermediate outputs r13
  const trace = h('details', { open: true }, h('summary', {}, h('strong', {}, 'Step-by-step trace '), h('span', { class: 'rep' }, run.parentId ? 'r16' : 'r12'), h('span', { class: 'hint' }, ' — edit any output and re-run only what follows it')));
  for (const meta of nodesMeta) {
    const st = run.nodes?.[meta.id];
    if (!st) continue;
    const key = `${run.id}:${meta.id}`;
    const has = st.output !== undefined;
    const row = h('div', { class: 'trace-row' },
      h('div', { class: 'row between' },
        h('span', {}, h('strong', {}, meta.label), ' ', meta.rep && h('span', { class: 'rep' }, meta.rep)),
        h('span', { class: `status s-${st.status}` }, st.status === 'running' ? h('span', { class: 'spinner' }) : st.status, st.ms != null ? ` · ${(st.ms / 1000).toFixed(1)}s` : '')),
      st.error && h('div', { class: 'err' }, st.error),
      st.filled && h('details', {}, h('summary', { class: 'hint' }, 'prompt sent'), h('pre', { class: 'filled' }, st.filled)));
    if (has && run.status !== 'running') {
      const draft = state.drafts[key];
      const ta = h('textarea', { rows: Math.min(8, toEditable(st.output).split('\n').length + 1), 'data-draft': key, oninput: (e) => { state.drafts[key] = e.target.value; btn.disabled = false; } }, draft ?? toEditable(st.output));
      const btn = h('button', { class: 'small', disabled: draft == null, onclick: async () => {
        let value;
        try { value = fromEditable(ta.value, st.output); } catch { return alert('Could not parse the edited value as JSON.'); }
        try {
          const next = await api('POST', `/api/runs/${run.id}/rerun`, { nodeId: meta.id, value });
          delete state.drafts[key];
          trackRun({ ...next, chainNodes: run.chainNodes });
        } catch (e) { alert(e.message); }
      } }, '↻ Re-run downstream with this edit');
      row.append(Array.isArray(st.output) && typeof st.output[0] === 'object' ? h('div', { class: 'val' }, renderValue(st.output)) : '', ta, h('div', { class: 'row' }, btn, h('span', { class: 'hint' }, Array.isArray(st.output) ? 'list: one item per line' : '')));
    } else if (has) {
      row.append(h('div', { class: 'val' }, renderValue(st.output)));
    }
    trace.append(row);
  }
  parts.push(trace);
  view.replaceChildren(...parts.filter(Boolean));
  if (focus) { const el = view.querySelector(`[data-draft="${focus}"]`); el?.focus(); }
}

// ---------------- Templates (processes 6–11) ----------------
let templates = [];
async function loadTemplates() {
  templates = await api('GET', '/api/templates');
  const sel = $('#templateSelect');
  for (const t of templates) sel.append(h('option', { value: t.id, selected: t.id === state.templateId }, `${t.name} (process ${t.process})`));
  renderTemplateInfo();
}
function renderTemplateInfo() {
  const t = templates.find((x) => x.id === state.templateId);
  $('#templateInfo').replaceChildren(t ? h('div', {}, h('strong', {}, t.name), h('p', {}, t.description), h('p', { class: 'hint' }, 'Grey tags on nodes show which representation of the design each step produces.')) : 'Load an example chain from the top bar to see the node types working together.');
}
$('#templateSelect').onchange = (e) => {
  const t = templates.find((x) => x.id === e.target.value);
  if (!t) return;
  if (state.chain.nodes.length && !confirm('Replace the current chain with this example?')) { e.target.value = state.templateId; return; }
  state.chain = structuredClone(t.chain);
  state.chain.nodes.forEach((n) => { n.config ||= {}; if (n.type === 'llm') { n.config.count ||= 1; n.config.each ||= ''; } });
  state.templateId = t.id;
  state.chainInput = t.sampleInput;
  state.tests = {};
  state.selected = null;
  $('#chainInput').value = t.sampleInput;
  autoLayout();
  persist();
  renderTemplateInfo();
  renderAll();
};
$('#newChainBtn').onclick = () => {
  if (state.chain.nodes.length && !confirm('Clear the canvas?')) return;
  const a = newNode('input', { label: 'Chain input' }), b = newNode('output', { label: 'Chain output' });
  state.chain = { nodes: [a, b], edges: [] };
  state.templateId = ''; state.tests = {}; state.selected = null;
  $('#templateSelect').value = '';
  autoLayout(); persist(); renderTemplateInfo(); renderAll();
};

function renderAll() {
  renderPlan();
  renderCanvas();
  renderInspector();
  renderRun();
  renderRunHistory();
  $('#deleteBtn').disabled = !state.selected;
}

$('#chainInput').value = state.chainInput;
if (!state.chain.nodes.length) {
  const a = newNode('input', { label: 'Chain input' }), b = newNode('output', { label: 'Chain output' });
  state.chain = { nodes: [a, b], edges: [{ id: uid('e'), from: a.id, to: b.id, port: 'value' }] };
  autoLayout();
}
renderAll();
loadTemplates();
window.addEventListener('resize', () => renderEdges());
canvas.addEventListener('scroll', () => renderEdges());
