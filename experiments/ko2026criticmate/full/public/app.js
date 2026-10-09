// System X client. Holds every representation of the design as application state,
// renders the stage pipeline, and calls one endpoint per model transformation.

const STORAGE_KEY = 'system-x-session-v1';

// ---------- state (one field per design identifier, without version) ----------
const emptyState = () => ({
  screenshot: null,            // screenshot_1 (data URL)
  task: '',                    // task_1
  default_guidelines: [],      // default_guidelines_1*
  sections: null, sections_v1: null,                       // sections_1 -> sections_2
  components: null, components_v1: null,                   // components_1 -> components_2
  component_analyses: null, component_analyses_v1: null,   // component_analyses_1 -> _2
  section_analyses: null, section_analyses_v1: null,       // section_analyses_1 -> _2
  priorities: '',              // priorities_1
  guidelines: null,            // guidelines_1 (each loop round is kept in guideline_history)
  guideline_history: [],       // [{guidelines, notes, at}]
  guideline_notes: '',         // guideline_notes_1
  section_gaps: null, section_gaps_v1: null,
  component_gaps: null, component_gaps_v1: null,
  root_causes: null,           // root_causes_1
  critiques: null, critiques_v1: null,   // critiques_1 -> critiques_2
  stale: {},
  warnings: {},
});
let S = load() || emptyState();
const ui = { busy: null, hover: null, selected: null, drawing: null, showComponents: true, openHistory: null };

function load() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; } }
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) { toast('Could not save session: ' + e.message); } }, 250); }

// ---------- step definitions (process order) ----------
const STEPS = [
  { key: 'sections', stage: 'Perception', title: 'Sections', op: '[model_1 extract] → [human modify]', run: 'Detect sections', endpoint: '/api/sections',
    ready: () => S.screenshot && S.task.trim(), payload: () => ({ screenshot: S.screenshot, task: S.task }) },
  { key: 'components', stage: 'Perception', title: 'Components', op: '[model_1 extract] → [human modify]', run: 'Detect components', endpoint: '/api/components',
    ready: () => S.sections?.length, payload: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections }) },
  { key: 'component_analyses', stage: 'Perception', title: 'Component analyses', op: '[model_1 generate]~ → [human modify]', run: 'Describe components', endpoint: '/api/component-analyses',
    ready: () => S.components?.length, payload: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections, components: S.components }) },
  { key: 'section_analyses', stage: 'Comprehension', title: 'Section analyses', op: '[model_1 compose]~ → [human modify]', run: 'Compose section analyses', endpoint: '/api/section-analyses',
    ready: () => S.component_analyses?.length, payload: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections, components: S.components, component_analyses: S.component_analyses }) },
  { key: 'guidelines', stage: 'Projection', title: 'Evaluation guidelines', op: '[human specify] → [model_2 compose]~ ⟲ [human specify] → [model_2 modify]~', run: 'Compose guidelines', endpoint: '/api/guidelines',
    ready: () => S.section_analyses?.length && S.priorities.trim(), payload: () => ({ screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses, section_analyses: S.section_analyses, default_guidelines: S.default_guidelines, priorities: S.priorities }) },
  { key: 'section_gaps', stage: 'Projection', title: 'Section-level gaps', op: '[model_2 evaluate]~ → [human modify]', run: 'Evaluate sections', endpoint: '/api/section-gaps',
    ready: () => S.guidelines?.length, payload: () => ({ screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses, section_analyses: S.section_analyses, guidelines: S.guidelines }) },
  { key: 'component_gaps', stage: 'Projection', title: 'Component-level gaps', op: '[model_2 evaluate]~ → [human modify]', run: 'Evaluate components', endpoint: '/api/component-gaps',
    ready: () => Array.isArray(S.section_gaps), payload: () => ({ screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses, section_analyses: S.section_analyses, guidelines: S.guidelines, section_gaps: S.section_gaps }) },
  { key: 'root_causes', stage: 'Projection', title: 'Root causes', op: '[model_2 compose]~', run: 'Group by root cause and write critique', endpoint: '/api/root-causes',
    ready: () => Array.isArray(S.component_gaps) && (S.section_gaps.length + S.component_gaps.length > 0),
    payload: () => ({ screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses, section_analyses: S.section_analyses, guidelines: S.guidelines, section_gaps: S.section_gaps, component_gaps: S.component_gaps }) },
  { key: 'critiques', stage: 'Projection', title: 'Final critique', op: '[model_2 generate]~ → [human modify]', run: 'Regenerate critique', endpoint: '/api/critiques',
    ready: () => S.root_causes?.length,
    payload: () => ({ screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses, section_analyses: S.section_analyses, guidelines: S.guidelines, section_gaps: S.section_gaps, component_gaps: S.component_gaps, root_causes: S.root_causes }) },
];
const stepIndex = (k) => STEPS.findIndex((s) => s.key === k);
const STAGES = ['Perception', 'Comprehension', 'Projection'];

function markDownstreamStale(key) {
  const i = stepIndex(key);
  let changed = false;
  for (const s of STEPS.slice(i + 1)) if (S[s.key] && !S.stale[s.key]) { S.stale[s.key] = true; changed = true; }
  if (changed) updateBadges();
}

// ---------- helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (sel) => document.querySelector(sel);
function toast(msg, ms = 5000) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms); }
const clone = (v) => JSON.parse(JSON.stringify(v));
function nextId(list, prefix) { let n = list.length + 1; const ids = new Set(list.map((x) => x.id)); while (ids.has(prefix + n)) n++; return prefix + n; }
const sectionName = (id) => S.sections?.find((s) => s.id === id)?.name || S.section_analyses?.find((s) => s.section_id === id)?.section_name || id;
const componentName = (id) => S.component_analyses?.find((c) => c.component_id === id)?.component_name || S.components?.find((c) => c.id === id)?.name || id;
const guidelineTitle = (id) => S.guidelines?.find((g) => g.id === id)?.title;

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---------- running model steps ----------
async function runStep(key, { extra = {}, endpoint } = {}) {
  const step = STEPS[stepIndex(key)];
  if (ui.busy) return;
  if (S[key] && !S.stale[key] && key !== 'guidelines' && !confirm(`Regenerate ${step.title.toLowerCase()}? Your edits to this step will be replaced; later steps will be marked stale.`)) return;
  ui.busy = key; render();
  try {
    const data = await api(endpoint || step.endpoint, { ...step.payload(), ...extra });
    applyResult(key, data);
    if (key === 'root_causes') {
      // [model_2 compose]~ is followed directly by [model_2 generate]~ — no human step in between.
      ui.busy = 'critiques'; render();
      const d2 = await api('/api/critiques', STEPS[stepIndex('critiques')].payload());
      applyResult('critiques', d2);
    }
  } catch (e) {
    toast(`${step.title}: ${e.message}`, 9000);
  } finally {
    ui.busy = null; save(); render();
  }
}

function applyResult(key, data) {
  S[key] = data[key];
  if (`${key}_v1` in S) S[`${key}_v1`] = clone(data[key]);
  S.warnings[key] = data.warnings || [];
  delete S.stale[key];
  markDownstreamStale(key);
}

// guidelines loop: [model_2 compose]~ first time, [model_2 modify]~ on each revision round
async function composeGuidelines() {
  if (S.guidelines && !confirm('Recompose guidelines from the priorities? The current guidelines stay in the round history.')) return;
  await runGuidelineCall('/api/guidelines', {}, null);
}
async function reviseGuidelines() {
  if (!S.guideline_notes.trim()) return toast('Write revision notes first.');
  await runGuidelineCall('/api/guidelines/revise', { guidelines: S.guidelines, guideline_notes: S.guideline_notes }, S.guideline_notes);
}
async function runGuidelineCall(endpoint, extra, notes) {
  if (ui.busy) return;
  ui.busy = 'guidelines'; render();
  try {
    const data = await api(endpoint, { ...STEPS[stepIndex('guidelines')].payload(), ...extra });
    S.guideline_history.push({ guidelines: data.guidelines, notes, priorities: S.priorities, at: new Date().toISOString() });
    S.guidelines = data.guidelines;
    S.warnings.guidelines = data.warnings || [];
    S.guideline_notes = '';
    delete S.stale.guidelines;
    markDownstreamStale('guidelines');
  } catch (e) { toast(`Guidelines: ${e.message}`, 9000); }
  finally { ui.busy = null; save(); render(); }
}

// ---------- rendering ----------
function render() {
  renderNav();
  renderSetup();
  renderCanvas();
  renderPipeline();
}

function stepStatus(s) {
  if (ui.busy === s.key) return ['running', 'running…'];
  if (S[s.key] && S.stale[s.key]) return ['stale', 'stale'];
  if (S[s.key]) return ['done', 'done'];
  if (s.ready()) return ['ready', 'ready'];
  return ['locked', 'waiting'];
}
function updateBadges() {
  for (const s of STEPS) {
    const b = document.querySelector(`[data-badge="${s.key}"]`);
    if (b) { const [cls, label] = stepStatus(s); b.className = `badge ${cls}`; b.textContent = label; }
  }
}

function renderNav() {
  const nav = $('#stage-nav'); nav.replaceChildren();
  for (const st of STAGES) {
    const steps = STEPS.filter((s) => s.stage === st);
    const done = steps.filter((s) => S[s.key] && !S.stale[s.key]).length;
    nav.append(h('a', { href: `#stage-${st}`, class: done === steps.length ? 'done' : done ? 'partial' : '' }, `${st} ${done}/${steps.length}`));
  }
}

function renderSetup() {
  const el = $('#setup'); el.replaceChildren();
  el.append(
    h('div', { class: 'setup' },
      h('label', { class: 'field' }, h('span', {}, 'Screenshot'),
        h('input', { type: 'file', accept: 'image/*', onchange: (e) => readScreenshot(e.target.files[0]) })),
      h('label', { class: 'field' }, h('span', {}, 'Task the screen supports'),
        h('input', { type: 'text', placeholder: 'e.g. Complete the purchase of the items in the cart', value: S.task,
          oninput: (e) => { S.task = e.target.value; save(); updateBadges(); },
          onchange: () => { if (S.sections) { S.stale.sections = true; markDownstreamStale('sections'); } render(); } })),
    ),
  );
}

function readScreenshot(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    S.screenshot = r.result;
    if (S.sections) { S.stale.sections = true; markDownstreamStale('sections'); }
    save(); render();
  };
  r.readAsDataURL(file);
}

function renderCanvas() {
  const c = $('#canvas'); c.replaceChildren();
  const legend = $('#legend'); legend.replaceChildren();
  if (!S.screenshot) { c.append(h('div', { class: 'placeholder' }, 'Upload a mobile UI screenshot to begin, or click “Load sample”.')); return; }
  const img = h('img', { src: S.screenshot, alt: 'screenshot', draggable: 'false' });
  c.append(img);
  const boxes = [];
  for (const s of S.sections || []) boxes.push({ kind: 'section', id: s.id, label: s.name, bbox: s.bbox });
  if (ui.showComponents) for (const k of S.components || []) boxes.push({ kind: 'component', id: k.id, label: k.name, bbox: k.bbox });
  for (const b of boxes) {
    if (!b.bbox || (b.bbox.w <= 0 && b.bbox.h <= 0)) continue;
    const active = (ui.hover && ui.hover.id === b.id) || (ui.selected && ui.selected.id === b.id);
    c.append(h('div', {
      class: `box ${b.kind}${active ? ' active' : ''}`, title: b.label,
      style: { left: b.bbox.x + '%', top: b.bbox.y + '%', width: b.bbox.w + '%', height: b.bbox.h + '%' },
      onclick: (e) => { e.stopPropagation(); ui.selected = { kind: b.kind, id: b.id }; render(); document.getElementById(`row-${b.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
    }, h('span', { class: 'tag' }, b.id)));
  }
  if (ui.drawing) {
    c.classList.add('drawing');
    legend.append(h('span', { class: 'drawing-hint' }, `Drag on the screenshot to redraw the box for ${ui.drawing.id}. `), h('button', { class: 'ghost small', onclick: () => { ui.drawing = null; render(); } }, 'Cancel'));
  } else c.classList.remove('drawing');
  legend.append(
    h('span', { class: 'key section' }, 'section'), h('span', { class: 'key component' }, 'component'),
    h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: ui.showComponents, onchange: (e) => { ui.showComponents = e.target.checked; renderCanvas(); } }), ' show components'),
  );
}

// direct manipulation: redraw a bounding box on the screenshot (part of [human modify] on sections/components)
function installDrawing() {
  const c = $('#canvas');
  let start = null; let ghost = null;
  const pct = (e) => { const r = c.getBoundingClientRect(); return { x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) }; };
  c.addEventListener('mousedown', (e) => { if (!ui.drawing) return; e.preventDefault(); start = pct(e); ghost = h('div', { class: 'box ghost' }); c.append(ghost); });
  window.addEventListener('mousemove', (e) => {
    if (!start) return; const p = pct(e);
    Object.assign(ghost.style, { left: Math.min(p.x, start.x) + '%', top: Math.min(p.y, start.y) + '%', width: Math.abs(p.x - start.x) + '%', height: Math.abs(p.y - start.y) + '%' });
  });
  window.addEventListener('mouseup', (e) => {
    if (!start) return; const p = pct(e);
    const bbox = { x: +Math.min(p.x, start.x).toFixed(1), y: +Math.min(p.y, start.y).toFixed(1), w: +Math.abs(p.x - start.x).toFixed(1), h: +Math.abs(p.y - start.y).toFixed(1) };
    start = null;
    if (bbox.w > 0.5 && bbox.h > 0.5) {
      const list = S[ui.drawing.list]; const it = list.find((x) => x.id === ui.drawing.id);
      if (it) { it.bbox = bbox; markDownstreamStale(ui.drawing.list); }
    }
    ui.drawing = null; save(); render();
  });
}

// ---------- pipeline ----------
function renderPipeline() {
  const root = $('#pipeline');
  const scroll = root.scrollTop;
  root.replaceChildren();
  for (const st of STAGES) {
    root.append(h('h2', { class: 'stage-title', id: `stage-${st}` }, st, h('small', {}, {
      Perception: 'structural recognition: what is on the screen',
      Comprehension: 'interpretation: what each part is for',
      Projection: 'evaluation: guidelines, gaps, root causes, and fixes',
    }[st])));
    for (const s of STEPS.filter((x) => x.stage === st)) root.append(renderCard(s));
  }
  root.scrollTop = scroll;
}

function renderCard(s) {
  const [cls, label] = stepStatus(s);
  const busy = ui.busy === s.key;
  const body = h('div', { class: 'card-body' });
  const head = h('div', { class: 'card-head' },
    h('div', {}, h('h3', {}, s.title), h('code', { class: 'op' }, s.op)),
    h('span', { class: `badge ${cls}`, 'data-badge': s.key }, label));
  const card = h('article', { class: `card ${cls}`, id: `card-${s.key}` }, head, body);

  if (s.key === 'guidelines') { renderGuidelines(body); return card; }

  const actions = h('div', { class: 'actions' });
  if (s.key !== 'critiques' || S.critiques) {
    actions.append(h('button', { class: S[s.key] ? 'secondary' : 'primary', disabled: !s.ready() || !!ui.busy, onclick: () => runStep(s.key) },
      busy ? 'Working…' : S[s.key] ? (s.key === 'root_causes' ? 'Regroup and rewrite critique' : 'Regenerate') : s.run));
  }
  if (S[`${s.key}_v1`] && JSON.stringify(S[`${s.key}_v1`]) !== JSON.stringify(S[s.key])) {
    actions.append(h('button', { class: 'ghost', disabled: !!ui.busy, onclick: () => { if (confirm('Discard your edits and restore the model output?')) { S[s.key] = clone(S[`${s.key}_v1`]); markDownstreamStale(s.key); save(); render(); } } }, 'Reset to model output'));
    actions.append(h('span', { class: 'edited' }, 'edited by designer'));
  }
  if (S.stale[s.key]) actions.append(h('span', { class: 'stale-note' }, 'An earlier step changed. Regenerate, or keep this version.'), h('button', { class: 'ghost small', onclick: () => { delete S.stale[s.key]; save(); updateBadges(); render(); } }, 'Keep'));
  body.append(actions);
  if (busy || (s.key === 'root_causes' && ui.busy === 'critiques')) body.append(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), ui.busy === 'critiques' && s.key === 'root_causes' ? 'Root causes grouped; writing the critique…' : 'The model is working. This can take a minute.'));
  for (const w of S.warnings[s.key] || []) body.append(h('div', { class: 'warning' }, '⚠ ' + w));
  if (!S[s.key]) { if (!s.ready()) body.append(h('p', { class: 'muted' }, waitingText(s.key))); return card; }

  const R = {
    sections: renderSections, components: renderComponents, component_analyses: renderComponentAnalyses, section_analyses: renderSectionAnalyses,
    section_gaps: () => renderGaps('section_gaps', 'section_id'), component_gaps: () => renderGaps('component_gaps', 'component_id'),
    root_causes: renderRootCauses, critiques: renderCritiques,
  }[s.key];
  body.append(R());
  return card;
}

function waitingText(key) {
  return {
    sections: 'Upload a screenshot and describe the task first.',
    components: 'Detect and confirm the sections first.',
    component_analyses: 'Detect and confirm the components first.',
    section_analyses: 'Describe the components first.',
    section_gaps: 'Compose the evaluation guidelines first.',
    component_gaps: 'Evaluate the sections first.',
    root_causes: 'Evaluate the components first. At least one gap is needed.',
    critiques: 'Group the gaps by root cause first. The critique is then written automatically.',
  }[key];
}

// generic editable list for [human modify] steps
function editableList(listKey, { fields, idKey = 'id', newItem, header, rowExtra, hoverId }) {
  const list = S[listKey];
  const wrap = h('div', { class: 'list' });
  if (header) wrap.append(header);
  list.forEach((item, i) => {
    const hid = hoverId ? hoverId(item) : item[idKey];
    const sel = ui.selected?.id === hid;
    const row = h('div', { class: `row${sel ? ' selected' : ''}`, id: `row-${hid}`,
      onmouseenter: () => { ui.hover = { id: hid }; renderCanvas(); }, onmouseleave: () => { ui.hover = null; renderCanvas(); } });
    row.append(h('div', { class: 'row-id' }, item[idKey] ?? ''));
    const grid = h('div', { class: 'row-fields' });
    for (const f of fields) grid.append(fieldInput(listKey, item, f));
    row.append(grid);
    const tools = h('div', { class: 'row-tools' });
    if (rowExtra) tools.append(...[].concat(rowExtra(item)));
    tools.append(h('button', { class: 'icon', title: 'Delete', onclick: () => { list.splice(i, 1); markDownstreamStale(listKey); save(); render(); } }, '✕'));
    row.append(tools);
    wrap.append(row);
  });
  if (newItem) wrap.append(h('button', { class: 'ghost add', onclick: () => { list.push(newItem()); markDownstreamStale(listKey); save(); render(); } }, '+ Add'));
  return wrap;
}

function fieldInput(listKey, item, f) {
  const onChange = (v) => { f.set ? f.set(item, v) : (item[f.key] = v); markDownstreamStale(listKey); save(); };
  const get = f.get ? f.get(item) : item[f.key];
  let input;
  if (f.type === 'textarea') input = h('textarea', { rows: f.rows || 2, value: get ?? '', oninput: (e) => onChange(e.target.value) });
  else if (f.type === 'select') {
    input = h('select', { onchange: (e) => { onChange(e.target.value); if (f.rerender) render(); } },
      ...f.options().map(([v, l]) => h('option', { value: v, selected: v === get }, l)));
  } else if (f.type === 'list') input = h('input', { type: 'text', value: (get || []).join(', '), onchange: (e) => { onChange(e.target.value.split(',').map((x) => x.trim()).filter(Boolean)); render(); } });
  else input = h('input', { type: 'text', value: get ?? '', oninput: (e) => onChange(e.target.value) });
  const label = h('label', { class: `f f-${f.width || 'full'}` }, h('span', {}, f.label), input);
  if (f.hint) label.append(h('small', { class: 'hint' }, f.hint(item)));
  return label;
}

const redrawBtn = (list) => (item) => h('button', { class: 'icon', title: 'Redraw box on the screenshot', onclick: () => { ui.drawing = { list, id: item.id }; ui.selected = { id: item.id }; render(); } }, '⬚');

function renderSections() {
  return editableList('sections', {
    fields: [{ key: 'name', label: 'Name', width: 'half' }, { key: 'description', label: 'Description', type: 'textarea' }],
    newItem: () => ({ id: nextId(S.sections, 's'), name: 'New section', description: '', bbox: { x: 0, y: 0, w: 0, h: 0 } }),
    rowExtra: redrawBtn('sections'),
  });
}
const COMPONENT_TYPES = ['button', 'text', 'input', 'image', 'icon', 'list', 'list_item', 'navigation', 'tab', 'toggle', 'card', 'link', 'other'];
function renderComponents() {
  return editableList('components', {
    fields: [
      { key: 'name', label: 'Name', width: 'half' },
      { key: 'type', label: 'Type', type: 'select', width: 'quarter', options: () => COMPONENT_TYPES.map((t) => [t, t]) },
      { key: 'section_id', label: 'Section', type: 'select', width: 'quarter', options: () => S.sections.map((s) => [s.id, `${s.id} · ${s.name}`]) },
    ],
    newItem: () => ({ id: nextId(S.components, 'c'), section_id: S.sections[0]?.id, name: 'New component', type: 'other', bbox: { x: 0, y: 0, w: 0, h: 0 } }),
    rowExtra: redrawBtn('components'),
  });
}
function renderComponentAnalyses() {
  return editableList('component_analyses', {
    idKey: 'component_id',
    fields: [
      { key: 'component_name', label: 'Component', width: 'half', hint: (a) => `in ${sectionName(a.section_id)}` },
      { key: 'visual', label: 'Visual characteristics', type: 'textarea' },
      { key: 'functional', label: 'Functional characteristics', type: 'textarea' },
    ],
  });
}
function renderSectionAnalyses() {
  return editableList('section_analyses', {
    idKey: 'section_id',
    fields: [
      { key: 'section_name', label: 'Section', width: 'half' },
      { key: 'role', label: 'Role', type: 'textarea', rows: 1 },
      { key: 'summary', label: 'Summary', type: 'textarea', rows: 3 },
    ],
  });
}

function renderGuidelines(body) {
  const busy = ui.busy === 'guidelines';
  // [human specify] priorities (+ default_guidelines_1 shown alongside)
  body.append(h('details', { class: 'defaults' }, h('summary', {}, `Default heuristics (${S.default_guidelines.length})`),
    h('ul', {}, ...S.default_guidelines.map((g) => h('li', {}, h('b', {}, `${g.id} ${g.title}. `), g.description)))));
  body.append(h('label', { class: 'f f-full' }, h('span', {}, 'Your evaluation priorities'),
    h('textarea', { rows: 3, placeholder: 'e.g. First-time users on small phones; make sure the payment step feels trustworthy; accessibility (contrast, touch targets).', value: S.priorities,
      oninput: (e) => { S.priorities = e.target.value; save(); }, onchange: () => render() })));
  const ready = STEPS[stepIndex('guidelines')].ready();
  const acts = h('div', { class: 'actions' },
    h('button', { class: S.guidelines ? 'secondary' : 'primary', disabled: !ready || !!ui.busy, onclick: composeGuidelines }, busy && !S.guideline_notes ? 'Working…' : S.guidelines ? 'Recompose from priorities' : 'Compose guidelines'));
  if (S.stale.guidelines) acts.append(h('span', { class: 'stale-note' }, 'An earlier step changed.'), h('button', { class: 'ghost small', onclick: () => { delete S.stale.guidelines; save(); render(); } }, 'Keep'));
  body.append(acts);
  if (!S.section_analyses) body.append(h('p', { class: 'muted' }, 'Compose the section analyses first.'));
  if (busy) body.append(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'The model is working…'));
  for (const w of S.warnings.guidelines || []) body.append(h('div', { class: 'warning' }, '⚠ ' + w));
  if (!S.guidelines) return;

  const round = S.guideline_history.length;
  body.append(h('div', { class: 'round' }, `Round ${round}`));
  body.append(h('ol', { class: 'guidelines' }, ...S.guidelines.map((g) =>
    h('li', {}, h('span', { class: `src ${g.source}` }, g.source), h('b', {}, `${g.id} · ${g.title}`), h('p', {}, g.description)))));

  // loop: [human specify] guideline_notes -> [model_2 modify]~ -> guidelines
  body.append(h('label', { class: 'f f-full' }, h('span', {}, 'Revision notes: what should change?'),
    h('textarea', { rows: 2, placeholder: 'e.g. Drop H10, it is not relevant here. Merge H4 and H8. Add a guideline about price transparency.', value: S.guideline_notes,
      oninput: (e) => { S.guideline_notes = e.target.value; save(); } })));
  body.append(h('div', { class: 'actions' },
    h('button', { class: 'secondary', disabled: !!ui.busy, onclick: reviseGuidelines }, busy && S.guideline_notes ? 'Revising…' : round > 1 ? 'Revise again' : 'Revise guidelines'),
    h('span', { class: 'muted' }, 'When the guidelines look right, go on to “Evaluate sections”.')));

  if (S.guideline_history.length > 1) {
    const hist = h('details', { class: 'history' }, h('summary', {}, `Earlier rounds (${S.guideline_history.length - 1})`));
    S.guideline_history.slice(0, -1).forEach((r, i) => {
      hist.append(h('div', { class: 'hist-round' },
        h('div', {}, h('b', {}, `Round ${i + 1}`), r.notes ? ` after notes: “${r.notes}”` : ' (composed from priorities)',
          h('button', { class: 'ghost small', onclick: () => { if (confirm(`Restore round ${i + 1}?`)) { S.guidelines = clone(r.guidelines); S.guideline_history.push({ guidelines: clone(r.guidelines), notes: `(restored round ${i + 1})`, at: new Date().toISOString() }); markDownstreamStale('guidelines'); save(); render(); } } }, 'Restore')),
        h('ul', {}, ...r.guidelines.map((g) => h('li', {}, `${g.id} · ${g.title}`)))));
    });
    body.append(hist);
  }
}

function renderGaps(key, targetKey) {
  const isSection = targetKey === 'section_id';
  const targets = isSection ? S.section_analyses.map((s) => [s.section_id, `${s.section_id} · ${s.section_name}`]) : S.component_analyses.map((c) => [c.component_id, `${c.component_id} · ${c.component_name}`]);
  if (S[key].length === 0) {
    const w = h('div', {}, h('p', { class: 'muted' }, 'No gaps found at this level.'));
    w.append(h('button', { class: 'ghost add', onclick: () => { S[key].push(newGap(key, targetKey, targets)); markDownstreamStale(key); save(); render(); } }, '+ Add gap'));
    return w;
  }
  return editableList(key, {
    hoverId: (g) => g[targetKey],
    fields: [
      { key: targetKey, label: isSection ? 'Section' : 'Component', type: 'select', width: 'half', options: () => targets },
      { key: 'severity', label: 'Severity', type: 'select', width: 'quarter', options: () => ['low', 'medium', 'high'].map((x) => [x, x]) },
      { key: 'guideline_ids', label: 'Guidelines', type: 'list', width: 'quarter', hint: (g) => (g.guideline_ids || []).map((id) => guidelineTitle(id) ? `${id}: ${guidelineTitle(id)}` : `${id}: unknown`).join(' · ') },
      { key: 'problem', label: 'Problem', type: 'textarea' },
    ],
    newItem: () => newGap(key, targetKey, targets),
  });
}
function newGap(key, targetKey, targets) {
  return { id: nextId(S[key], key === 'section_gaps' ? 'sg' : 'cg'), [targetKey]: targets[0]?.[0], guideline_ids: [], problem: '', severity: 'medium' };
}

function renderRootCauses() {
  // root_causes_1 is not edited by a human in the design; shown read-only.
  const gapText = (id) => {
    const g = S.section_gaps.find((x) => x.id === id) || S.component_gaps.find((x) => x.id === id);
    if (!g) return id;
    return `${id} (${g.section_id ? sectionName(g.section_id) : componentName(g.component_id)}): ${g.problem}`;
  };
  return h('ol', { class: 'roots' }, ...S.root_causes.map((r) => h('li', {}, h('b', {}, `${r.id} · ${r.cause}`), h('ul', {}, ...r.gap_ids.map((id) => h('li', {}, gapText(id)))))));
}

function renderCritiques() {
  const wrap = h('div', {});
  wrap.append(h('div', { class: 'actions' },
    h('button', { class: 'ghost', onclick: exportMarkdown }, 'Export critique (Markdown)'),
    h('button', { class: 'ghost', onclick: () => download('critique.json', JSON.stringify({ task: S.task, critiques: S.critiques }, null, 2), 'application/json') }, 'Export critique (JSON)')));
  S.critiques.forEach((c, i) => {
    const card = h('div', { class: `critique sev-${c.severity}` });
    const field = (f) => fieldInput('critiques', c, f);
    card.append(
      h('div', { class: 'crit-head' }, field({ key: 'title', label: 'Issue', width: 'half' }), field({ key: 'severity', label: 'Severity', type: 'select', width: 'quarter', options: () => ['low', 'medium', 'high'].map((x) => [x, x]), rerender: true }),
        h('button', { class: 'icon', title: 'Delete', onclick: () => { S.critiques.splice(i, 1); save(); render(); } }, '✕')),
      c.root_cause ? h('div', { class: 'rc' }, 'Root cause: ', c.root_cause) : null,
      field({ key: 'problem', label: 'Problem', type: 'textarea', rows: 3 }),
      field({ key: 'fix', label: 'Proposed fix', type: 'textarea', rows: 3 }),
      h('div', { class: 'two' }, field({ key: 'affected', label: 'Affected elements', type: 'list' }), field({ key: 'guidelines', label: 'Violated guidelines', type: 'list' })),
    );
    wrap.append(card);
  });
  wrap.append(h('button', { class: 'ghost add', onclick: () => { S.critiques.push({ id: nextId(S.critiques, 'cr'), title: 'New issue', problem: '', root_cause: '', affected: [], guidelines: [], severity: 'medium', fix: '' }); save(); render(); } }, '+ Add critique'));
  return wrap;
}

// ---------- export / import ----------
function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove();
}
function exportMarkdown() {
  const order = { high: 0, medium: 1, low: 2 };
  const md = [`# UI critique`, '', `**Task:** ${S.task}`, '',
    ...[...S.critiques].sort((a, b) => order[a.severity] - order[b.severity]).flatMap((c, i) => [
      `## ${i + 1}. ${c.title} (${c.severity})`, '', c.root_cause ? `*Root cause:* ${c.root_cause}\n` : '', `**Problem.** ${c.problem}`, '', `**Fix.** ${c.fix}`, '',
      `*Affected:* ${c.affected.join(', ') || '—'}  `, `*Guidelines:* ${c.guidelines.join(', ') || '—'}`, '']),
  ].join('\n');
  download('critique.md', md, 'text/markdown');
}

// ---------- boot ----------
async function boot() {
  if (!S.default_guidelines?.length) {
    try { const r = await fetch('/api/default-guidelines'); S.default_guidelines = (await r.json()).default_guidelines; save(); } catch { /* offline */ }
  }
  $('#btn-new').onclick = () => { if (confirm('Start a new session? The current session will be discarded.')) { const d = S.default_guidelines; S = emptyState(); S.default_guidelines = d; save(); render(); } };
  $('#btn-export').onclick = () => download('system-x-session.json', JSON.stringify(S), 'application/json');
  $('#file-import').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { S = { ...emptyState(), ...JSON.parse(await f.text()) }; save(); render(); } catch (err) { toast('Import failed: ' + err.message); } };
  $('#btn-sample').onclick = async () => {
    if (S.sections && !confirm('Replace the current session with the sample?')) return;
    const blob = await (await fetch('samples/checkout.png')).blob();
    const r = new FileReader();
    r.onload = () => { const d = S.default_guidelines; S = emptyState(); S.default_guidelines = d; S.screenshot = r.result; S.task = 'Review the order and pay for it'; save(); render(); };
    r.readAsDataURL(blob);
  };
  installDrawing();
  render();
}
boot();
