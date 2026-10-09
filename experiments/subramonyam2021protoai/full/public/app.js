// System X frontend. Names follow the design identifiers (persona_data → personaData, etc.).
import {
  MODEL_COLS, FRAME, WIDGET_TYPES, OPS, parseCSV, toCSV, distinctValues, buildExamples, mergeModelOutputs,
  assignErrorTags, tagCounts, applyCondition, validateCondition, evalCondition, escapeHtml as esc,
  renderPrototypeHTML, renderWidgetInner, isWidgetVisible,
} from './core.js';

const STORE_KEY = 'system-x-project-v1';
const TABS = [
  { id: 'data', label: 'Data & Model', process: 1 },
  { id: 'design', label: 'Design', process: 2 },
  { id: 'preview', label: 'Preview & Repair', process: 3 },
  { id: 'desired', label: 'Desired Behavior', process: 4 },
];
const DESIRED_COLS = ['desired_prediction', 'desired_confidence', 'desired_explanation'];

let catalog = [];          // model_catalog_1 (fetched from the server)
const fresh = () => ({
  tab: 'data',
  datasetName: null,
  personaData: null,       // persona_data_1
  modelChoice: null,       // model_choice_1
  inputMapping: { inputs: {}, groundTruth: '', positiveLabel: '' }, // input_mapping_1
  modelData: null,         // model_data_1 / model_data_2 (version in modelDataVersion)
  modelDataVersion: 0,
  modelRun: { status: 'idle', error: null, modelId: null, at: null },
  instance: null,          // instance_1: row _id
  designContext: 'all',
  prototype: { version: 1, widgets: [] }, // prototype_1
  prototypeHistory: [],    // earlier prototype versions, kept for comparison / revert
  selectedWidget: null,
  preview: { filter: 'all', selected: null, version: 'current' },
  diagnosis: '',           // diagnosis_1
  conditions: [],          // condition_1 records that have been executed
  conditionDraft: { name: 'low_confidence', combinator: 'all', clauses: [{ column: MODEL_COLS.confidence, op: '<', value: '0.7' }] },
  rounds: [],              // finished analyse-and-repair rounds
  desiredOutputs: {},      // desired_outputs_1: row _id → {desired_prediction, …}
});
let state = load() || fresh();

function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE_KEY)); return s ? { ...fresh(), ...s, modelRun: { ...fresh().modelRun, ...(s.modelRun?.status === 'running' ? {} : s.modelRun) } } : null; }
  catch { return null; }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
function set(patch) { Object.assign(state, patch); save(); render(); }
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}
const spec = () => catalog.find(m => m.id === state.modelChoice);
const instanceRow = () => state.modelData?.rows.find(r => r._id === state.instance) || null;
const uid = () => Math.random().toString(36).slice(2, 9);

// ============================================================ rendering
function render() {
  document.getElementById('tabs').innerHTML = TABS.map(t =>
    `<button data-tab="${t.id}" class="${state.tab === t.id ? 'active' : ''}"><span class="num">${t.process}</span>${t.label}</button>`).join('');
  const app = document.getElementById('app');
  const views = { data: viewData, design: viewDesign, preview: viewPreview, desired: viewDesired };
  app.innerHTML = views[state.tab]();
  ({ data: bindData, design: bindDesign, preview: bindPreview, desired: bindDesired })[state.tab](app);
}

function tableHTML(table, { selectable = false, selectedId = null, tags = null, editable = false, gt = '', extraCols = [], extraRender = null, limitCols = null } = {}) {
  const cols = limitCols || table.columns;
  const cls = c => Object.values(MODEL_COLS).includes(c) ? 'model-col' : (table.conditionColumns || []).includes(c) ? 'cond-col' : c === gt ? 'gt-col' : '';
  const cell = (r, c) => {
    const v = r[c];
    if (c === MODEL_COLS.confidence && v !== '' && v != null) return `<span class="bar" style="width:${Math.round(Number(v) * 40)}px"></span>${Math.round(Number(v) * 100)}%`;
    if (typeof v === 'boolean') return v ? '<b>✓ true</b>' : '<span class="hint">false</span>';
    return esc(v);
  };
  return `<div class="table-wrap"><table><thead><tr><th>#</th>${tags ? '<th>tag</th>' : ''}${cols.map(c => `<th class="${cls(c)}">${esc(c)}</th>`).join('')}${extraCols.map(c => `<th class="desired-col">${esc(c)}</th>`).join('')}</tr></thead><tbody>
    ${table.rows.map(r => `<tr data-row="${r._id}" class="${selectable ? 'clickable' : ''} ${r._id === selectedId ? 'selected' : ''}"><td>${r._id}</td>
      ${tags ? `<td>${tags[r._id] ? `<span class="tag ${tags[r._id]}">${tags[r._id]}</span>` : ''}</td>` : ''}
      ${cols.map(c => `<td ${editable && !cls(c).includes('model') && !cls(c).includes('cond') ? `contenteditable data-col="${esc(c)}"` : ''}>${cell(r, c)}</td>`).join('')}
      ${extraRender ? extraRender(r) : ''}</tr>`).join('')}
  </tbody></table></div>`;
}

// ============================================================ process 1 — Configure and simulate model
function viewData() {
  const s = spec();
  const pd = state.personaData;
  const run = state.modelRun;
  const mappingReady = s && pd && s.inputs.every(i => pd.columns.includes(state.inputMapping.inputs[i.name]));
  return `<div class="grid2">
  <div class="stack">
    <div class="panel">
      <h2>1 · Example data</h2>
      <p class="hint">Import a spreadsheet (CSV) of example inputs with ground-truth labels.</p>
      <div class="row">
        <label class="button">Upload CSV<input id="csv-file" type="file" accept=".csv,text/csv" hidden></label>
        <button data-sample="emails.csv">Sample: emails</button>
        <button data-sample="reviews.csv">Sample: reviews</button>
      </div>
      ${pd ? `<p class="hint" style="margin-top:8px">Loaded <b>${esc(state.datasetName)}</b>: ${pd.rows.length} rows × ${pd.columns.length} columns.</p>` : ''}
    </div>
    <div class="panel">
      <h2>2 · Choose a model</h2>
      <p class="hint">Models available to run on your examples.</p>
      <div class="cards">${catalog.map(m => `<div class="card ${m.id === state.modelChoice ? 'selected' : ''}" data-model="${m.id}">
        <div class="title">${esc(m.name)}</div><div class="meta">${esc(m.task)}</div>
        <div class="meta">inputs: ${m.inputs.map(i => `<span class="chip">${esc(i.name)}</span>`).join('')}</div>
        <div class="meta">outputs: ${m.classes.map(c => `<span class="chip">${esc(c)}</span>`).join('')}<span class="chip">confidence</span><span class="chip">explanation</span></div>
      </div>`).join('') || '<div class="hint">Loading models…</div>'}</div>
    </div>
    ${s && pd ? `<div class="panel">
      <h2>3 · Map columns</h2>
      <p class="hint">Which spreadsheet column feeds each required model input, and which column holds the ground truth.</p>
      <div class="mapping">
        ${s.inputs.map(i => `<label title="${esc(i.description)}">${esc(i.name)}</label>
          <select data-map-input="${esc(i.name)}"><option value="">— choose column —</option>${pd.columns.map(c => `<option ${state.inputMapping.inputs[i.name] === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`).join('')}
        <label>ground truth</label>
        <select id="map-gt"><option value="">— none —</option>${pd.columns.map(c => `<option ${state.inputMapping.groundTruth === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        ${state.inputMapping.groundTruth ? `<label>“${esc(s.positiveClass)}” means</label>
          <select id="map-pos"><option value="">— ground-truth value —</option>${distinctValues(pd, state.inputMapping.groundTruth).map(v => `<option ${state.inputMapping.positiveLabel === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
      </div>
      <div class="row" style="margin-top:12px">
        <button class="primary" id="run-model" ${!mappingReady || run.status === 'running' ? 'disabled' : ''}>${state.modelData ? 'Re-run model' : 'Run model'}</button>
        ${run.status === 'running' ? `<span><span class="spinner"></span>Running ${esc(s.name)} on ${pd.rows.length} examples…</span>` : ''}
      </div>
      ${run.status === 'error' ? `<div class="status error" style="margin-top:8px">${esc(run.error)}</div>` : ''}
      ${run.status === 'done' && state.modelData ? `<div class="status" style="margin-top:8px">Outputs of ${esc(catalog.find(m => m.id === run.modelId)?.name || run.modelId)} added as columns. Continue in <a href="#" data-goto="design">Design</a>.</div>` : ''}
    </div>` : ''}
  </div>
  <div class="panel">
    ${pd ? `<div class="row" style="justify-content:space-between"><h2>${state.modelData ? 'Data with model outputs' : 'Example data'}</h2>
        <div class="row"><button id="add-row">Add row</button>${state.modelData ? '<button id="dl-model-data">Download CSV</button>' : ''}</div></div>
      <p class="hint">${state.modelData ? 'Blue columns are model outputs, green is ground truth, orange are calculated conditions.' : 'Cells are editable.'}</p>
      ${tableHTML(state.modelData || pd, { editable: true, gt: state.inputMapping.groundTruth })}`
    : '<div class="empty">Import a CSV or load a sample dataset to begin.</div>'}
  </div></div>`;
}

function loadPersonaData(name, text) {
  try {
    const personaData = parseCSV(text);
    const base = fresh();
    set({ ...base, tab: 'data', datasetName: name, personaData, modelChoice: state.modelChoice, prototype: state.prototype, prototypeHistory: state.prototypeHistory });
    autoMap();
  } catch (e) { toast(e.message); }
}

/** Suggest a mapping by matching column names; the designer can change it. */
function autoMap() {
  const s = spec(), pd = state.personaData;
  if (!s || !pd) return;
  const inputs = { ...state.inputMapping.inputs };
  for (const i of s.inputs) {
    if (inputs[i.name] && pd.columns.includes(inputs[i.name])) continue;
    inputs[i.name] = pd.columns.find(c => c.toLowerCase() === i.name) || pd.columns.find(c => c.toLowerCase().includes(i.name)) || '';
  }
  let { groundTruth, positiveLabel } = state.inputMapping;
  if (!groundTruth) groundTruth = pd.columns.find(c => /label|truth|gold|needs|actual/i.test(c)) || '';
  if (groundTruth && !distinctValues(pd, groundTruth).includes(positiveLabel)) {
    const vals = distinctValues(pd, groundTruth);
    positiveLabel = vals.find(v => v.toLowerCase() === s.positiveClass) || vals.find(v => /^(yes|true|1)$/i.test(v)) || '';
  }
  set({ inputMapping: { inputs, groundTruth, positiveLabel } });
}

async function runModelStep() {
  const s = spec();
  let examples;
  try { examples = buildExamples(state.personaData, s, state.inputMapping); }
  catch (e) { return toast(e.message); }
  set({ modelRun: { status: 'running', error: null, modelId: s.id, at: Date.now() } });
  try {
    const res = await fetch('/api/run-model', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelId: s.id, examples }) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    let modelData = mergeModelOutputs(state.personaData, body.results);
    for (const c of state.conditions) { try { modelData = applyCondition(modelData, c); } catch { /* column gone */ } }
    set({ modelData, modelDataVersion: 1, modelRun: { status: 'done', error: null, modelId: s.id, at: Date.now() }, instance: state.instance ?? modelData.rows[0]?._id ?? null });
  } catch (e) {
    set({ modelRun: { status: 'error', error: `Model run failed: ${e.message}`, modelId: s.id, at: Date.now() } });
  }
}

function bindData(app) {
  app.querySelector('#csv-file')?.addEventListener('change', async e => {
    const f = e.target.files[0]; if (f) loadPersonaData(f.name, await f.text());
  });
  app.querySelectorAll('[data-sample]').forEach(b => b.onclick = async () => {
    const name = b.dataset.sample; loadPersonaData(name, await (await fetch(`/samples/${name}`)).text());
  });
  app.querySelectorAll('[data-model]').forEach(c => c.onclick = () => {
    if (state.modelChoice !== c.dataset.model) { set({ modelChoice: c.dataset.model, inputMapping: { inputs: {}, groundTruth: state.inputMapping.groundTruth, positiveLabel: '' } }); autoMap(); }
  });
  app.querySelectorAll('[data-map-input]').forEach(sel => sel.onchange = () =>
    set({ inputMapping: { ...state.inputMapping, inputs: { ...state.inputMapping.inputs, [sel.dataset.mapInput]: sel.value } } }));
  const gt = app.querySelector('#map-gt'); if (gt) gt.onchange = () => { set({ inputMapping: { ...state.inputMapping, groundTruth: gt.value, positiveLabel: '' } }); autoMap(); };
  const pos = app.querySelector('#map-pos'); if (pos) pos.onchange = () => set({ inputMapping: { ...state.inputMapping, positiveLabel: pos.value } });
  const run = app.querySelector('#run-model'); if (run) run.onclick = runModelStep;
  const dl = app.querySelector('#dl-model-data'); if (dl) dl.onclick = () => download('model_data.csv', toCSV(state.modelData), 'text/csv');
  const add = app.querySelector('#add-row'); if (add) add.onclick = () => {
    const pd = state.personaData; const id = Math.max(0, ...pd.rows.map(r => r._id)) + 1;
    const row = { _id: id, ...Object.fromEntries(pd.columns.map(c => [c, ''])) };
    const patch = { personaData: { ...pd, rows: [...pd.rows, row] } };
    if (state.modelData) patch.modelData = { ...state.modelData, rows: [...state.modelData.rows, { ...row, [MODEL_COLS.prediction]: '', [MODEL_COLS.confidence]: '', [MODEL_COLS.explanation]: '' }] };
    set(patch);
  };
  bindCellEdits(app);
  app.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); set({ tab: a.dataset.goto }); });
}

/** Editing an input cell updates persona_data (and the carried-forward copy in model_data). */
function bindCellEdits(app) {
  app.querySelectorAll('td[contenteditable]').forEach(td => td.addEventListener('blur', () => {
    const id = Number(td.closest('tr').dataset.row), col = td.dataset.col, val = td.textContent;
    const upd = t => t && { ...t, rows: t.rows.map(r => (r._id === id ? { ...r, [col]: val } : r)) };
    if (state.personaData.rows.find(r => r._id === id)?.[col] === val) return;
    Object.assign(state, { personaData: upd(state.personaData), modelData: upd(state.modelData) });
    save();
  }));
}

// ============================================================ process 2 — Design interface by instance (+ human modify of process 3)
function contextRows() {
  const md = state.modelData; if (!md) return [];
  const c = state.designContext;
  if (c === 'all') return md.rows;
  if (c.startsWith('pred:')) return md.rows.filter(r => String(r[MODEL_COLS.prediction]) === c.slice(5));
  if (c.startsWith('cond:')) return md.rows.filter(r => r[c.slice(5)] === true);
  if (c.startsWith('tag:')) { const tags = currentTags(); return md.rows.filter(r => tags[r._id] === c.slice(4)); }
  return md.rows;
}

function viewDesign() {
  const md = state.modelData;
  if (!md) return `<div class="panel empty">Run a model in <a href="#" data-goto="data">Data & Model</a> first — the design is built from model outputs.</div>`;
  const row = instanceRow();
  const w = state.prototype.widgets.find(x => x.id === state.selectedWidget);
  const s = spec();
  const rows = contextRows();
  const preds = s ? s.classes : distinctValues(md, MODEL_COLS.prediction);
  const lastRound = state.rounds.at(-1);
  return `<div class="grid3">
  <div class="stack">
    <div class="panel">
      <h3 style="margin-top:0">Example to design around</h3>
      <select id="ctx" style="width:100%;margin-bottom:6px">
        <option value="all">All examples (${md.rows.length})</option>
        ${preds.map(p => `<option value="pred:${esc(p)}" ${state.designContext === 'pred:' + p ? 'selected' : ''}>Predicted ${esc(p)}</option>`).join('')}
        ${['FP', 'FN'].map(t => `<option value="tag:${t}" ${state.designContext === 'tag:' + t ? 'selected' : ''}>${t === 'FP' ? 'False positives' : 'False negatives'}</option>`).join('')}
        ${(md.conditionColumns || []).map(c => `<option value="cond:${esc(c)}" ${state.designContext === 'cond:' + c ? 'selected' : ''}>${esc(c)} = true</option>`).join('')}
      </select>
      <div class="table-wrap" style="max-height:220px"><table><tbody>
        ${rows.map(r => `<tr data-row="${r._id}" class="clickable ${r._id === state.instance ? 'selected' : ''}"><td>${r._id}</td><td>${esc(String(r[s?.inputs[0] && state.inputMapping.inputs[s.inputs[0].name]] ?? '').slice(0, 40))}</td><td>${esc(r[MODEL_COLS.prediction])}</td></tr>`).join('') || '<tr><td class="hint">No rows in this context</td></tr>'}
      </tbody></table></div>
    </div>
    <div class="panel palette">
      <h3 style="margin-top:0">Add control</h3>
      ${Object.entries(WIDGET_TYPES).map(([t, d]) => `<button data-add="${t}">+ ${d.label}</button>`).join('')}
      ${state.prototype.widgets.length === 0 ? '<button id="quick-start" class="primary" style="margin-top:6px">Quick start from this example</button>' : ''}
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Values of example #${row?._id ?? '–'}</h3>
      <p class="hint">Click a column to bind it to the selected control (or add a data field).</p>
      <div class="columns-list">${md.columns.map(c => `<div><code data-col="${esc(c)}">{{${esc(c)}}}</code><span class="v">${esc(row?.[c])}</span></div>`).join('')}</div>
    </div>
  </div>
  <div class="stack">
    <div class="row" style="justify-content:space-between">
      <div><b>Wireframe</b> <span class="hint">v${state.prototype.version} · showing example #${row?._id ?? '–'}</span></div>
      <div class="row"><button data-goto="preview" class="primary">Preview all examples →</button></div>
    </div>
    ${lastRound && state.rounds.length && state.prototypeHistory.length && state.prototypeHistory.at(-1).version === state.prototype.version - 1
      ? `<div class="status">Repair round ${lastRound.round}: ${esc(lastRound.diagnosis || 'no notes')} ${lastRound.conditions.length ? `— use <b>${lastRound.conditions.map(esc).join(', ')}</b> in “Visible when” to show guidance or a manual fallback only for flagged inputs.` : ''}</div>` : ''}
    <div class="frame canvas" id="canvas" style="width:${FRAME.width}px;height:${FRAME.height}px">
      ${state.prototype.widgets.map(x => `<div class="widget ${x.id === state.selectedWidget ? 'selected' : ''} ${x.visibleIf?.column ? 'conditional' : ''} ${isWidgetVisible(x, row) ? '' : 'hidden-now'}"
        data-id="${x.id}" data-cond="${esc(x.visibleIf?.column ? (x.visibleIf.when === 'false' ? 'not ' : '') + x.visibleIf.column : '')}"
        style="left:${x.x}px;top:${x.y}px;width:${x.w}px;height:${x.h}px">${renderWidgetInner(x, row)}${x.id === state.selectedWidget ? '<div class="handle"></div>' : ''}</div>`).join('')}
      ${state.prototype.widgets.length === 0 ? '<div class="empty" style="position:absolute;inset:0;padding-top:200px">Add controls from the left</div>' : ''}
    </div>
  </div>
  <div class="panel props">
    ${w ? `<div class="row" style="justify-content:space-between"><b>${WIDGET_TYPES[w.type].label}</b><button id="del-widget" class="danger">Delete</button></div>
      <label>Text (use {{column}} to bind values)</label><textarea id="p-text" rows="3">${esc(w.text)}</textarea>
      ${w.type === 'field' || w.type === 'confidence' ? `<label>Bound column</label><select id="p-column"><option value="">—</option>${md.columns.map(c => `<option ${w.column === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
      <label>Visible when</label>
      <div class="row"><select id="p-vis-col"><option value="">always</option>${(md.conditionColumns || []).map(c => `<option ${w.visibleIf?.column === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        ${w.visibleIf?.column ? `<select id="p-vis-when"><option value="true">is true</option><option value="false" ${w.visibleIf.when === 'false' ? 'selected' : ''}>is false</option></select>` : ''}</div>
      ${(md.conditionColumns || []).length === 0 ? '<p class="hint">Define a condition in Preview & Repair to make controls conditional.</p>' : ''}
      <label>Position and size</label>
      <div class="row">${['x', 'y', 'w', 'h'].map(k => `<span>${k}<input type="number" data-geom="${k}" value="${w[k]}"></span>`).join('')}</div>`
    : '<p class="hint">Select a control on the wireframe to edit its text, data binding, and visibility. Drag to move, drag the corner to resize.</p>'}
    ${state.prototypeHistory.length ? `<h3>Versions</h3><ul class="rounds">${state.prototypeHistory.map(v => `<li>v${v.version} · ${v.widgets.length} controls <button data-revert="${v.version}">Revert to</button></li>`).join('')}<li><b>v${state.prototype.version}</b> (current)</li></ul>` : ''}
  </div></div>`;
}

function updatePrototype(widgets) { set({ prototype: { ...state.prototype, widgets } }); }
function patchWidget(id, patch) { updatePrototype(state.prototype.widgets.map(w => (w.id === id ? { ...w, ...patch } : w))); }

function addWidget(type, extra = {}) {
  const d = WIDGET_TYPES[type];
  const maxY = Math.max(10, ...state.prototype.widgets.map(w => w.y + w.h + 10));
  const w = { id: uid(), type, x: 20, y: Math.min(maxY, FRAME.height - d.h - 10), w: d.w, h: d.h, text: d.text, column: type === 'confidence' ? MODEL_COLS.confidence : '', visibleIf: null, ...extra };
  state.selectedWidget = w.id;
  updatePrototype([...state.prototype.widgets, w]);
}

function quickStart() {
  const s = spec();
  const ws = [{ type: 'heading', text: s ? s.name.replace(/ (filter|detector|classifier|moderator)$/i, '') : 'Item' }];
  for (const i of s?.inputs || []) ws.push({ type: 'field', text: i.name, column: state.inputMapping.inputs[i.name], h: i.name === 'body' || i.name === 'text' || i.name === 'comment' ? 70 : 48 });
  ws.push({ type: 'badge' }, { type: 'confidence' }, { type: 'button' });
  let y = 16;
  const widgets = ws.map(o => {
    const d = WIDGET_TYPES[o.type];
    const w = { id: uid(), x: 20, y, w: d.w, h: o.h || d.h, text: d.text, column: o.type === 'confidence' ? MODEL_COLS.confidence : '', visibleIf: null, ...o };
    y += w.h + 12; return w;
  });
  updatePrototype(widgets);
}

function bindDesign(app) {
  app.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); set({ tab: a.dataset.goto }); });
  if (!state.modelData) return;
  const ctx = app.querySelector('#ctx'); ctx.onchange = () => set({ designContext: ctx.value });
  app.querySelectorAll('tr[data-row]').forEach(tr => tr.onclick = () => set({ instance: Number(tr.dataset.row) }));
  app.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addWidget(b.dataset.add));
  app.querySelector('#quick-start')?.addEventListener('click', quickStart);
  app.querySelectorAll('code[data-col]').forEach(c => c.onclick = () => {
    const col = c.dataset.col;
    const w = state.prototype.widgets.find(x => x.id === state.selectedWidget);
    if (!w) return addWidget('field', { text: col, column: col });
    if (w.type === 'field' || w.type === 'confidence') patchWidget(w.id, { column: col });
    else patchWidget(w.id, { text: `${w.text}${w.text ? ' ' : ''}{{${col}}}` });
  });
  app.querySelectorAll('[data-revert]').forEach(b => b.onclick = () => {
    const v = state.prototypeHistory.find(h => h.version === Number(b.dataset.revert));
    if (v && confirm(`Replace the current wireframe with v${v.version}? The current version is kept in the history.`)) {
      set({ prototypeHistory: [...state.prototypeHistory, structuredClone(state.prototype)], prototype: { version: state.prototype.version + 1, widgets: structuredClone(v.widgets) }, selectedWidget: null });
    }
  });
  const w = state.prototype.widgets.find(x => x.id === state.selectedWidget);
  if (w) {
    app.querySelector('#p-text').oninput = e => { w.text = e.target.value; save(); refreshCanvasWidget(app, w); };
    app.querySelector('#p-text').onchange = () => render();
    app.querySelector('#p-column')?.addEventListener('change', e => patchWidget(w.id, { column: e.target.value }));
    app.querySelector('#p-vis-col').onchange = e => patchWidget(w.id, { visibleIf: e.target.value ? { column: e.target.value, when: 'true' } : null });
    app.querySelector('#p-vis-when')?.addEventListener('change', e => patchWidget(w.id, { visibleIf: { ...w.visibleIf, when: e.target.value } }));
    app.querySelectorAll('[data-geom]').forEach(i => i.onchange = () => patchWidget(w.id, { [i.dataset.geom]: Math.max(0, Number(i.value) || 0) }));
    app.querySelector('#del-widget').onclick = () => { state.selectedWidget = null; updatePrototype(state.prototype.widgets.filter(x => x.id !== w.id)); };
  }
  bindCanvasDrag(app.querySelector('#canvas'));
}

function refreshCanvasWidget(app, w) {
  const el = app.querySelector(`.widget[data-id="${w.id}"]`);
  if (el) el.innerHTML = renderWidgetInner(w, instanceRow()) + '<div class="handle"></div>';
}

function bindCanvasDrag(canvas) {
  canvas.addEventListener('pointerdown', e => {
    const el = e.target.closest('.widget');
    if (!el) { if (state.selectedWidget) set({ selectedWidget: null }); return; }
    const w = state.prototype.widgets.find(x => x.id === el.dataset.id);
    const resizing = e.target.classList.contains('handle');
    const start = { mx: e.clientX, my: e.clientY, x: w.x, y: w.y, w: w.w, h: w.h };
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const snap = v => Math.round(v / 4) * 4;
    const onMove = ev => {
      const dx = ev.clientX - start.mx, dy = ev.clientY - start.my;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (resizing) {
        w.w = Math.max(20, Math.min(FRAME.width - w.x, snap(start.w + dx)));
        w.h = Math.max(16, Math.min(FRAME.height - w.y, snap(start.h + dy)));
      } else {
        w.x = Math.max(0, Math.min(FRAME.width - w.w, snap(start.x + dx)));
        w.y = Math.max(0, Math.min(FRAME.height - w.h, snap(start.y + dy)));
      }
      Object.assign(el.style, { left: w.x + 'px', top: w.y + 'px', width: w.w + 'px', height: w.h + 'px' });
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp);
      if (moved || state.selectedWidget !== w.id) { state.selectedWidget = w.id; save(); render(); }
    };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp);
  });
}

// ============================================================ process 3 — Preview, analyze, and repair
function currentTags() {
  const s = spec();
  if (!state.modelData || !s || !state.inputMapping.groundTruth || !state.inputMapping.positiveLabel) return {};
  return assignErrorTags(state.modelData, state.inputMapping, s.positiveClass); // [tool assign] error_tags_1
}

function previewPrototype() {
  if (state.preview.version === 'current') return state.prototype;
  return state.prototypeHistory.find(h => h.version === Number(state.preview.version)) || state.prototype;
}

function viewPreview() {
  const md = state.modelData;
  if (!md) return `<div class="panel empty">Run a model in <a href="#" data-goto="data">Data & Model</a> first.</div>`;
  if (state.prototype.widgets.length === 0) return `<div class="panel empty">Create a wireframe in <a href="#" data-goto="design">Design</a> first.</div>`;
  const tags = currentTags();
  const counts = tagCounts(tags);
  const f = state.preview.filter;
  const proto = previewPrototype();
  const rows = md.rows.filter(r => f === 'all' ? true : f === 'errors' ? ['FP', 'FN'].includes(tags[r._id]) : f.startsWith('cond:') ? r[f.slice(5)] === true : tags[r._id] === f);
  const sel = md.rows.find(r => r._id === state.preview.selected);
  const d = state.conditionDraft;
  const lastCond = state.conditions.at(-1);
  const flagged = lastCond ? md.rows.filter(r => r[lastCond.name] === true) : [];
  const flaggedErr = flagged.filter(r => ['FP', 'FN'].includes(tags[r._id])).length;
  const totalErr = counts.FP + counts.FN;
  const noGt = !Object.keys(tags).length;
  return `<div class="grid2" style="grid-template-columns: 1fr 380px">
  <div class="stack">
    <div class="panel">
      <div class="row" style="justify-content:space-between">
        <div class="counts">
          ${[['all', 'All', md.rows.length], ['errors', 'Errors', totalErr], ['FP', 'False pos.', counts.FP], ['FN', 'False neg.', counts.FN], ['TP', 'True pos.', counts.TP], ['TN', 'True neg.', counts.TN]]
            .map(([k, l, n]) => `<div class="c ${f === k ? 'active' : ''}" data-filter="${k}"><b>${n}</b>${l}</div>`).join('')}
          ${(md.conditionColumns || []).map(c => `<div class="c ${f === 'cond:' + c ? 'active' : ''}" data-filter="cond:${esc(c)}" style="background:var(--warn-soft)"><b>${md.rows.filter(r => r[c] === true).length}</b>${esc(c)}</div>`).join('')}
        </div>
        <div>Wireframe <select id="pv-version"><option value="current">v${state.prototype.version} (current)</option>${state.prototypeHistory.slice().reverse().map(h => `<option value="${h.version}" ${String(state.preview.version) === String(h.version) ? 'selected' : ''}>v${h.version}</option>`).join('')}</select></div>
      </div>
      ${noGt ? '<p class="status error">Map a ground-truth column and its positive value in Data & Model to tag false positives and false negatives.</p>' : ''}
    </div>
    <div class="gallery">
      ${rows.map(r => `<div class="preview ${tags[r._id] || ''} ${r._id === state.preview.selected ? 'selected' : ''}" data-preview="${r._id}">
        <div class="thumb"><div class="frame" style="width:${FRAME.width}px;height:${FRAME.height}px">${renderPrototypeHTML(proto, r)}</div></div>
        <div class="cap"><span>#${r._id} ${tags[r._id] ? `<span class="tag ${tags[r._id]}">${tags[r._id]}</span>` : ''}</span>
          <span class="hint">pred ${esc(r[MODEL_COLS.prediction])} · truth ${esc(r[state.inputMapping.groundTruth] ?? '–')}</span></div>
      </div>`).join('') || '<div class="empty">No examples match this filter.</div>'}
    </div>
  </div>
  <div class="stack">
    <div class="panel">
      <h3 style="margin-top:0">Inspect</h3>
      ${sel ? `<div class="big-preview"><div class="frame" style="width:${FRAME.width}px;height:${FRAME.height}px;transform:scale(.8);transform-origin:0 0;margin-bottom:-${FRAME.height * 0.2}px">${renderPrototypeHTML(proto, sel)}</div></div>
        <p style="font-size:13px">#${sel._id} ${tags[sel._id] ? `<span class="tag ${tags[sel._id]}">${tags[sel._id]}</span>` : ''} — model said <b>${esc(sel[MODEL_COLS.prediction])}</b> (${Math.round(Number(sel[MODEL_COLS.confidence]) * 100)}%), truth <b>${esc(sel[state.inputMapping.groundTruth])}</b>.<br><i>${esc(sel[MODEL_COLS.explanation])}</i></p>`
      : '<p class="hint">Click a preview to inspect it. False positives and false negatives are outlined in red and purple.</p>'}
      <h3>Diagnosis</h3>
      <textarea id="diagnosis" rows="4" placeholder="Why does the interface fail on these examples? e.g. short reviews get confident but wrong predictions, and users get no way to override.">${esc(state.diagnosis)}</textarea>
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Condition for problematic inputs</h3>
      <div class="row" style="margin-bottom:6px"><input id="c-name" value="${esc(d.name)}" placeholder="name, e.g. low_confidence" style="flex:1">
        <select id="c-comb"><option value="all">all of</option><option value="any" ${d.combinator === 'any' ? 'selected' : ''}>any of</option></select></div>
      ${d.clauses.map((c, i) => `<div class="clause">
        <select data-clause="${i}" data-k="column">${md.columns.filter(x => x !== d.name).map(x => `<option ${c.column === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
        <select data-clause="${i}" data-k="op">${OPS.map(o => `<option ${c.op === o ? 'selected' : ''}>${o}</option>`).join('')}</select>
        <input data-clause="${i}" data-k="value" value="${esc(c.value)}" ${/empty/.test(c.op) ? 'disabled' : ''}>
        <button data-del-clause="${i}" title="remove">×</button></div>`).join('')}
      <div class="row"><button id="add-clause">+ clause</button><button class="primary" id="apply-cond">Calculate column</button></div>
      ${lastCond ? `<div class="status" style="margin-top:8px"><b>${esc(lastCond.name)}</b> flags ${flagged.length} of ${md.rows.length} examples${noGt ? '' : `, covering ${flaggedErr} of ${totalErr} errors`}. ${state.conditions.length > 1 ? `Other conditions: ${state.conditions.slice(0, -1).map(c => esc(c.name)).join(', ')}.` : ''}</div>` : ''}
    </div>
    <div class="panel">
      <h3 style="margin-top:0">Revise interface</h3>
      <p class="hint">Saves wireframe v${state.prototype.version} and this round's notes, then opens the designer to add conditional guidance or a manual fallback.</p>
      <button class="primary" id="revise">Revise interface →</button>
      ${state.rounds.length ? `<h3>Earlier rounds</h3><ul class="rounds">${state.rounds.map(r => `<li><b>Round ${r.round}</b> (v${r.prototypeVersion}, FP ${r.counts.FP} / FN ${r.counts.FN})${r.conditions.length ? ` · ${r.conditions.map(esc).join(', ')}` : ''}<br><span class="hint">${esc(r.diagnosis || '—')}</span></li>`).join('')}</ul>` : ''}
    </div>
  </div></div>`;
}

function bindPreview(app) {
  app.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); set({ tab: a.dataset.goto }); });
  if (!state.modelData || !state.prototype.widgets.length) return;
  app.querySelectorAll('[data-filter]').forEach(c => c.onclick = () => set({ preview: { ...state.preview, filter: c.dataset.filter } }));
  app.querySelectorAll('[data-preview]').forEach(p => p.onclick = () => set({ preview: { ...state.preview, selected: Number(p.dataset.preview) } }));
  app.querySelector('#pv-version').onchange = e => set({ preview: { ...state.preview, version: e.target.value } });
  app.querySelector('#diagnosis').oninput = e => { state.diagnosis = e.target.value; save(); };
  const d = state.conditionDraft;
  app.querySelector('#c-name').oninput = e => { d.name = e.target.value.trim(); save(); };
  app.querySelector('#c-comb').onchange = e => { d.combinator = e.target.value; save(); };
  app.querySelectorAll('[data-clause]').forEach(i => (i.tagName === 'INPUT' ? (i.oninput = upd) : (i.onchange = e => { upd(e); render(); })));
  function upd(e) { d.clauses[Number(e.target.dataset.clause)][e.target.dataset.k] = e.target.value; save(); }
  app.querySelectorAll('[data-del-clause]').forEach(b => b.onclick = () => { d.clauses.splice(Number(b.dataset.delClause), 1); save(); render(); });
  app.querySelector('#add-clause').onclick = () => { d.clauses.push({ column: state.modelData.columns[0], op: '=', value: '' }); save(); render(); };
  app.querySelector('#apply-cond').onclick = () => {
    try {
      const condition = structuredClone(d);                       // condition_1
      validateCondition(condition, state.modelData.columns.filter(c => c !== condition.name));
      const modelData = applyCondition(state.modelData, condition); // [tool execute] → model_data_2
      const conditions = [...state.conditions.filter(c => c.name !== condition.name), condition];
      set({ modelData, modelDataVersion: state.modelDataVersion + 1, conditions, preview: { ...state.preview, filter: 'cond:' + condition.name } });
    } catch (e) { toast(e.message); }
  };
  app.querySelector('#revise').onclick = () => {
    const tags = currentTags();
    const round = { round: state.rounds.length + 1, diagnosis: state.diagnosis, conditions: state.conditions.map(c => c.name), prototypeVersion: state.prototype.version, counts: tagCounts(tags) };
    const flaggedCol = state.conditions.at(-1)?.name;
    const firstFlagged = flaggedCol && state.modelData.rows.find(r => r[flaggedCol] === true);
    set({
      rounds: [...state.rounds, round],
      diagnosis: '',
      prototypeHistory: [...state.prototypeHistory, structuredClone(state.prototype)],
      prototype: { version: state.prototype.version + 1, widgets: structuredClone(state.prototype.widgets) },
      preview: { ...state.preview, version: 'current' },
      instance: firstFlagged ? firstFlagged._id : state.instance,
      designContext: flaggedCol ? 'cond:' + flaggedCol : state.designContext,
      tab: 'design',
    });
  };
}

// ============================================================ process 4 — Specify desired model behavior
function viewDesired() {
  const pd = state.personaData;
  if (!pd) return `<div class="panel empty">Import example inputs in <a href="#" data-goto="data">Data & Model</a> first (or start from a sample), then write the outputs you want the model to give.</div>`;
  const s = spec();
  const classes = s?.classes;
  return `<div class="panel">
    <div class="row" style="justify-content:space-between"><div><h2>Desired model behavior</h2>
      <p class="hint">No model yet? Enter the output you want for each example. The purple columns are a specification you can share with the engineering team.</p></div>
      <div class="row"><button id="dl-spec">Download specification (CSV)</button></div></div>
    ${tableHTML(pd, {
      gt: state.inputMapping.groundTruth, extraCols: DESIRED_COLS,
      extraRender: r => {
        const d = state.desiredOutputs[r._id] || {};
        return `<td>${classes ? `<select data-desired="${r._id}" data-k="desired_prediction"><option value=""></option>${classes.map(c => `<option ${d.desired_prediction === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : `<input data-desired="${r._id}" data-k="desired_prediction" value="${esc(d.desired_prediction ?? '')}" size="10">`}</td>
          <td><input type="number" min="0" max="1" step="0.05" data-desired="${r._id}" data-k="desired_confidence" value="${esc(d.desired_confidence ?? '')}" style="width:70px"></td>
          <td><input data-desired="${r._id}" data-k="desired_explanation" value="${esc(d.desired_explanation ?? '')}" size="34"></td>`;
      },
    })}
  </div>`;
}

function bindDesired(app) {
  app.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); set({ tab: a.dataset.goto }); });
  app.querySelectorAll('[data-desired]').forEach(i => i.onchange = () => {
    const id = Number(i.dataset.desired); let v = i.value;
    if (i.dataset.k === 'desired_confidence' && v !== '') v = String(Math.min(1, Math.max(0, Number(v))));
    state.desiredOutputs = { ...state.desiredOutputs, [id]: { ...state.desiredOutputs[id], [i.dataset.k]: v } };
    save();
  });
  app.querySelector('#dl-spec')?.addEventListener('click', () => {
    const pd = state.personaData;
    download('desired_outputs.csv', toCSV({ columns: [...pd.columns, ...DESIRED_COLS], rows: pd.rows.map(r => ({ ...r, ...state.desiredOutputs[r._id] })) }), 'text/csv');
  });
}

// ============================================================ shell
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.getElementById('tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (b) set({ tab: b.dataset.tab, selectedWidget: null });
});
document.getElementById('export-project').onclick = () => download('system-x-project.json', JSON.stringify(state, null, 2), 'application/json');
document.getElementById('import-project').onchange = async e => {
  try { const s = JSON.parse(await e.target.files[0].text()); state = { ...fresh(), ...s }; save(); render(); }
  catch { toast('Not a valid project file'); }
};
document.getElementById('reset-project').onclick = () => { if (confirm('Clear the whole project?')) { state = fresh(); save(); render(); } };

render();
fetch('/api/models').then(r => r.json()).then(m => { catalog = m; render(); }).catch(() => toast('Could not load the model catalog'));
// expose for debugging in the console
window.systemX = { get state() { return state; }, evalCondition };
