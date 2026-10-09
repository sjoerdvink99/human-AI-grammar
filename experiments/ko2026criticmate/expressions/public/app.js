// System X frontend. Names follow design.json identifiers (without versions where the state holds one value).
const KEY = 'systemx-session-v1';
const $ = (sel) => document.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------- state ----------------
const EMPTY = {
  stage: 0, screenshot: null, task: '',
  sections_1: null, sections_2: null, components_1: null, components_2: null,
  component_analyses_1: null, component_analyses_2: null, section_analyses_1: null, section_analyses_2: null,
  priorities_1: '', guidelines_1: null, guideline_rounds: [], guideline_notes_1: '',
  section_gaps_1: null, section_gaps_2: null, component_gaps_1: null, component_gaps_2: null,
  root_causes_1: null, critiques_1: null, critiques_2: null,
};
let S = { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) || 'null') || {}) };
let default_guidelines = [];
let ui = { selected: null, hover: null, drawFor: null, error: '', busy: false };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

// ---------------- stages = states of the process ----------------
// produced: keys written when entering the stage; step: the model op that produced them.
const STAGES = [
  { title: 'Screenshot & task', actor: 'human' },
  { title: 'Sections', actor: 'model_1 extract · human modify', step: 'extractSections', produced: ['sections_1', 'sections_2'] },
  { title: 'Components', actor: 'model_1 extract · human modify', step: 'extractComponents', produced: ['components_1', 'components_2'] },
  { title: 'Component analyses', actor: 'model_1 generate · human modify', step: 'generateComponentAnalyses', produced: ['component_analyses_1', 'component_analyses_2'] },
  { title: 'Section analyses', actor: 'model_1 compose · human modify', step: 'composeSectionAnalyses', produced: ['section_analyses_1', 'section_analyses_2'] },
  { title: 'Priorities', actor: 'human specify', produced: [] },
  { title: 'Guidelines', actor: 'model_2 compose/modify · human specify', step: 'composeGuidelines', produced: ['guidelines_1', 'guideline_rounds', 'guideline_notes_1'] },
  { title: 'Section gaps', actor: 'model_2 evaluate · human modify', step: 'evaluateSectionGaps', produced: ['section_gaps_1', 'section_gaps_2'] },
  { title: 'Component gaps', actor: 'model_2 evaluate · human modify', step: 'evaluateComponentGaps', produced: ['component_gaps_1', 'component_gaps_2', 'root_causes_1'] },
  { title: 'Critiques', actor: 'model_2 compose · generate · human modify', step: 'generateCritiques', produced: ['critiques_1', 'critiques_2'] },
];

// Inputs for each model step: exactly the representations of the preceding state.
const INPUTS = {
  extractSections: () => ({ screenshot: S.screenshot, task: S.task }),
  extractComponents: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections_2 }),
  generateComponentAnalyses: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections_2, components: S.components_2 }),
  composeSectionAnalyses: () => ({ screenshot: S.screenshot, task: S.task, sections: S.sections_2, components: S.components_2, component_analyses: S.component_analyses_2 }),
  composeGuidelines: () => ({ ...afterAnalyses(), priorities: S.priorities_1 }),
  modifyGuidelines: () => ({ ...afterAnalyses(), guidelines: S.guidelines_1, guideline_notes: S.guideline_notes_1 }),
  evaluateSectionGaps: () => ({ ...afterAnalyses(), guidelines: S.guidelines_1 }),
  evaluateComponentGaps: () => ({ ...afterAnalyses(), guidelines: S.guidelines_1, section_gaps: S.section_gaps_2 }),
  composeRootCauses: () => ({ ...afterAnalyses(), guidelines: S.guidelines_1, section_gaps: S.section_gaps_2, component_gaps: S.component_gaps_2 }),
  generateCritiques: () => ({ ...INPUTS.composeRootCauses(), root_causes: S.root_causes_1 }),
};
function afterAnalyses() {
  return { screenshot: S.screenshot, task: S.task, component_analyses: S.component_analyses_2, section_analyses: S.section_analyses_2 };
}

async function runStep(step, label) {
  ui.busy = true; ui.error = '';
  const t0 = Date.now();
  $('#busy').classList.remove('hidden');
  const tick = setInterval(() => ($('#busyText').textContent = `${label} … ${Math.round((Date.now() - t0) / 1000)}s`), 500);
  render();
  try {
    const res = await fetch(`/api/steps/${step}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(INPUTS[step]()) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body.output;
  } catch (e) {
    ui.error = `${label} failed: ${e.message}`;
    throw e;
  } finally {
    clearInterval(tick); ui.busy = false; $('#busy').classList.add('hidden');
  }
}

// Run the model step that enters stage `i` and store versions _1 (model) and _2 (human-editable copy).
async function enterStage(i) {
  const st = STAGES[i];
  try {
    if (i === 6) {
      const g = await runStep('composeGuidelines', 'model_2 composing guidelines');
      S.guidelines_1 = g; S.guideline_rounds = [{ guidelines: g, notes: null }]; S.guideline_notes_1 = '';
    } else if (i === 8) {
      const g = await runStep('evaluateComponentGaps', 'model_2 evaluating components');
      S.component_gaps_1 = g; S.component_gaps_2 = clone(g); S.root_causes_1 = null;
    } else if (i === 9) {
      S.root_causes_1 = await runStep('composeRootCauses', 'model_2 composing root causes');
      save(); render();
      const c = await runStep('generateCritiques', 'model_2 generating critiques');
      S.critiques_1 = c; S.critiques_2 = clone(c);
    } else if (st.step) {
      const out = await runStep(st.step, `${st.actor.split(' · ')[0]} — ${st.title.toLowerCase()}`);
      S[st.produced[0]] = out; S[st.produced[1]] = clone(out);
    }
    S.stage = i; ui.selected = null; save();
  } catch { /* error shown */ }
  render();
}

function reopen(i) {
  if (i === S.stage) return;
  if (i > S.stage) return;
  if (!confirm(`Go back to "${STAGES[i].title}"? Results of later steps will be discarded.`)) return;
  for (let j = i + 1; j < STAGES.length; j++) for (const k of STAGES[j].produced || []) S[k] = clone(EMPTY[k]);
  if (i < 5) S.priorities_1 = '';
  S.stage = i; ui.selected = null; save(); render();
}

// ---------------- screenshot canvas (screenshot_1 + spatial overlays) ----------------
function overlayBoxes() {
  const st = S.stage;
  const boxes = [];
  if (st === 1) S.sections_2.forEach((s) => boxes.push({ id: s.id, label: s.name, bbox: s.bbox, cls: 'box', item: s, editable: true }));
  if (st === 2) {
    S.sections_2.forEach((s) => boxes.push({ id: s.id, label: s.name, bbox: s.bbox, cls: 'box faint' }));
    S.components_2.forEach((c) => boxes.push({ id: c.id, label: c.name, bbox: c.bbox, cls: 'box comp', item: c, editable: true }));
  }
  if (st === 3) {
    S.sections_2.forEach((s) => boxes.push({ id: s.id, label: s.name, bbox: s.bbox, cls: 'box faint' }));
    S.component_analyses_2.forEach((c) => boxes.push({ id: c.component_id, label: c.component_name, bbox: c.bbox, cls: 'box comp' }));
  }
  if (st >= 4 && st <= 8) {
    S.section_analyses_2.forEach((s) => boxes.push({ id: s.section_id, label: s.section_name, bbox: s.bbox, cls: st === 4 ? 'box' : 'box faint' }));
    if (st !== 4) S.component_analyses_2.forEach((c) => boxes.push({ id: c.component_id, label: '', bbox: c.bbox, cls: 'box faint' }));
  }
  return boxes;
}
// Which overlay ids correspond to the hovered/selected card (gaps point at their targets).
function highlightedIds() {
  const ids = new Set();
  for (const key of [ui.hover, ui.selected]) {
    if (!key) continue;
    ids.add(key);
    const gap = [...(S.section_gaps_2 || []), ...(S.component_gaps_2 || [])].find((g) => g.id === key);
    if (gap) ids.add(gap.component_id || gap.section_id);
  }
  return ids;
}

function renderCanvas() {
  const wrap = $('#canvasWrap');
  wrap.innerHTML = '';
  $('#canvasHint').textContent = '';
  if (!S.screenshot) {
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'hidden', onchange: (e) => upload(e.target.files[0]) });
    const dz = h('div', { class: 'dropzone', onclick: () => input.click() },
      h('p', {}, h('strong', {}, 'Drop a UI screenshot here'), ' or click to choose a file'), h('p', {}, 'PNG, JPEG or WebP'), input);
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); upload(e.dataTransfer.files[0]); });
    wrap.append(dz);
    return;
  }
  const img = h('img', { src: S.screenshot.url, alt: 'UI screenshot', draggable: 'false' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  wrap.append(img, svg);
  const hl = highlightedIds();
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  for (const b of overlayBoxes()) {
    const { x, y, w, h: hh } = b.bbox;
    const cls = [b.cls, hl.has(b.id) ? (b.editable ? 'sel' : 'hl') : '', b.editable ? 'editable' : ''].join(' ');
    const r = el('rect', { x, y, width: w, height: hh, class: cls });
    r.addEventListener('mouseenter', () => { ui.hover = b.id; renderHighlights(); });
    r.addEventListener('mouseleave', () => { ui.hover = null; renderHighlights(); });
    r.addEventListener('click', () => { ui.selected = b.id; render(); document.getElementById(`card-${b.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    if (b.editable) r.addEventListener('mousedown', (e) => startDrag(e, svg, b.item, 'move'));
    svg.append(r);
    if (b.label) wrap.append(h('div', { class: `boxlabel ${hl.has(b.id) ? 'on' : ''}`, style: `left:${x}%;top:${y}%` }, b.label));
    if (b.editable) {
      const hd = el('rect', { x: x + w - 1.2, y: y + hh - 1.2, width: 2.4, height: 2.4, class: 'handle' });
      hd.addEventListener('mousedown', (e) => startDrag(e, svg, b.item, 'resize'));
      svg.append(hd);
    }
  }
  if (ui.drawFor) {
    svg.classList.add('drawing');
    svg.addEventListener('mousedown', (e) => { if (e.target === svg) startDraw(e, svg); });
    $('#canvasHint').textContent = 'Drag on the screenshot to draw the box. Press Esc to cancel.';
  } else if (S.stage === 1 || S.stage === 2) {
    $('#canvasHint').textContent = 'Drag a box to move it, drag its corner handle to resize, click it to select its card.';
  }
}
function renderHighlights() {
  const hl = highlightedIds();
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('sel', hl.has(c.dataset.id)));
  renderCanvas();
}
function pct(e, svg) {
  const r = svg.getBoundingClientRect();
  return { x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)) };
}
function startDrag(e, svg, item, mode) {
  e.preventDefault(); e.stopPropagation();
  const p0 = pct(e, svg); const b0 = { ...item.bbox };
  const move = (ev) => {
    const p = pct(ev, svg); const dx = p.x - p0.x, dy = p.y - p0.y;
    if (mode === 'move') item.bbox = { ...b0, x: Math.min(100 - b0.w, Math.max(0, b0.x + dx)), y: Math.min(100 - b0.h, Math.max(0, b0.y + dy)) };
    else item.bbox = { ...b0, w: Math.max(1, Math.min(100 - b0.x, b0.w + dx)), h: Math.max(1, Math.min(100 - b0.y, b0.h + dy)) };
    renderCanvas();
  };
  const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); save(); };
  window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
}
function startDraw(e, svg) {
  e.preventDefault();
  const p0 = pct(e, svg); const item = ui.drawFor;
  const move = (ev) => {
    const p = pct(ev, svg);
    item.bbox = { x: Math.min(p.x, p0.x), y: Math.min(p.y, p0.y), w: Math.max(1, Math.abs(p.x - p0.x)), h: Math.max(1, Math.abs(p.y - p0.y)) };
    renderCanvas();
  };
  const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); ui.drawFor = null; save(); render(); };
  window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
}
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.drawFor) { ui.drawFor = null; render(); } });

async function upload(file) {
  if (!file) return;
  const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  const res = await fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl }) });
  const body = await res.json();
  if (!res.ok) { ui.error = body.error; return render(); }
  S.screenshot = body; save(); render();
}

// ---------------- generic record-list editor (human modify) ----------------
// fields: [{ key, label, type: 'text'|'textarea'|'select'|'ro', options }]
function recordList({ items, idKey = 'id', titleKey, fields, editable = true, onDelete, cardClass, extra }) {
  return items.map((it) => {
    const id = it[idKey];
    const field = (f) => {
      const ro = !editable || f.type === 'ro';
      let input;
      if (f.type === 'select') {
        input = h('select', { disabled: ro, onchange: (e) => { it[f.key] = e.target.value; if (f.onChange) f.onChange(it); save(); if (f.rerender) render(); } },
          f.options().map(([v, l]) => h('option', { value: v, selected: it[f.key] === v ? 'selected' : null }, l)));
      } else if (f.type === 'textarea' || f.type === 'ro') {
        input = h('textarea', { rows: 2, readonly: ro, value: Array.isArray(it[f.key]) ? it[f.key].join(', ') : it[f.key] ?? '', oninput: (e) => { it[f.key] = e.target.value; save(); } });
      } else {
        input = h('input', { readonly: ro, value: it[f.key] ?? '', oninput: (e) => { it[f.key] = e.target.value; save(); } });
      }
      return h('div', {}, h('label', { class: 'f' }, f.label), input);
    };
    const title = h('input', { value: it[titleKey] ?? '', readonly: !editable, oninput: (e) => { it[titleKey] = e.target.value; save(); renderCanvas(); } });
    const isSel = highlightedIds().has(id);
    return h('div', {
      class: `card ${isSel ? 'sel' : ''} ${cardClass ? cardClass(it) : ''}`, id: `card-${id}`, 'data-id': id,
      onmouseenter: () => { ui.hover = id; renderCanvas(); }, onmouseleave: () => { ui.hover = null; renderCanvas(); },
      onfocusin: () => { if (ui.selected !== id) { ui.selected = id; renderHighlights(); } },
    },
    h('div', { class: 'head' }, h('span', { class: 'id' }, id), title,
      editable && it.bbox ? h('button', { class: 'small', title: 'Draw a new box on the screenshot', onclick: () => { ui.drawFor = it; render(); } }, 'Box') : null,
      editable && onDelete ? h('button', { class: 'small danger', title: 'Delete', onclick: () => { onDelete(it); save(); render(); } }, '✕') : null),
    fields.map(field), extra ? extra(it) : null);
  });
}
const sevField = { key: 'severity', label: 'Severity', type: 'select', options: () => [['high', 'high'], ['medium', 'medium'], ['low', 'low']], rerender: true };
const relField = { key: 'task_relevance', label: 'Task relevance', type: 'select', options: () => [['high', 'high'], ['medium', 'medium'], ['low', 'low']] };
const guidelineField = { key: 'guideline_id', label: 'Guideline', type: 'select', options: () => [['', '(none)'], ...S.guidelines_1.map((g) => [g.id, `${g.id} · ${g.title}`])] };
const nextId = (items, key, prefix) => { let n = items.length + 1; while (items.some((i) => i[key] === `${prefix}${n}`)) n++; return `${prefix}${n}`; };
const remove = (arr, it) => arr.splice(arr.indexOf(it), 1);

// ---------------- stage panels ----------------
function header(title, ops) {
  return [h('h2', {}, title), h('div', { class: 'op' }, ...ops.map((o, i) => [i ? ' → ' : '', h('code', {}, o)]))];
}
const taskRef = () => h('div', { class: 'task-ref' }, h('strong', {}, 'Task: '), S.task);
function actions(...btns) { return h('div', { class: 'actions' }, ...btns); }
function regenerate(i) {
  return h('button', { disabled: ui.busy, title: 'Run this generative step again with the same input; your edits here are replaced', onclick: () => { if (confirm('Regenerate? Your edits on this page will be replaced.')) enterStage(i); } }, '↻ Regenerate');
}
const next = (i, label) => h('button', { class: 'primary', disabled: ui.busy, onclick: () => enterStage(i) }, label);

const PANELS = [
  // 0: screenshot_1 + task_1 + default_guidelines_1*
  () => [
    ...header('Screenshot & task', ['(screenshot_1) + (task_1) + (default_guidelines_1)*']),
    h('p', {}, 'Upload a screenshot of the interface on the left and describe the task its users are trying to complete.'),
    h('label', { class: 'f' }, 'User task'),
    h('textarea', { rows: 4, placeholder: 'e.g. A first-time visitor wants to book a table for two this Friday evening.', value: S.task, oninput: (e) => { S.task = e.target.value; save(); $('#go0').disabled = !(S.task.trim() && S.screenshot); } }),
    S.screenshot ? h('p', { class: 'hint' }, 'Screenshot loaded. ', h('button', { class: 'small', onclick: () => { S.screenshot = null; save(); render(); } }, 'Replace')) : null,
    h('details', { open: true }, h('summary', {}, `Default guidelines (${default_guidelines.length})`), guidelineRefList(default_guidelines)),
    actions(h('button', { id: 'go0', class: 'primary', disabled: ui.busy || !(S.task.trim() && S.screenshot), onclick: () => enterStage(1) }, 'Extract sections →')),
  ],
  // 1: sections_1 -> [human modify] -> sections_2
  () => [
    ...header('Sections', ['[model_1 extract]', '(sections_1)*', '[human modify]', '(sections_2)*']),
    taskRef(),
    h('p', { class: 'hint' }, 'Review the sections model_1 found. Rename, describe, redraw, delete or add sections.'),
    recordList({ items: S.sections_2, titleKey: 'name', fields: [{ key: 'description', label: 'Description', type: 'textarea' }],
      onDelete: (it) => { remove(S.sections_2, it); } }),
    actions(h('button', { onclick: () => { const s = { id: nextId(S.sections_2, 'id', 's'), name: 'New section', description: '', bbox: { x: 10, y: 10, w: 30, h: 20 } }; S.sections_2.push(s); ui.drawFor = s; save(); render(); } }, '+ Add section'),
      regenerate(1), h('span', { class: 'spacer' }), h('button', { class: 'primary', disabled: ui.busy || !S.sections_2.length, onclick: () => enterStage(2) }, 'Extract components →')),
  ],
  // 2: components
  () => {
    const secOpts = () => S.sections_2.map((s) => [s.id, `${s.id} · ${s.name}`]);
    return [
      ...header('Components', ['[model_1 extract]', '(components_1)*', '[human modify]', '(components_2)*']),
      taskRef(),
      h('p', { class: 'hint' }, 'Components found inside each section. Fix names, types, section membership and boxes.'),
      S.sections_2.map((s) => [
        h('div', { class: 'group-title' }, `${s.id} · ${s.name}`),
        recordList({ items: S.components_2.filter((c) => c.section_id === s.id), titleKey: 'name',
          fields: [{ key: 'type', label: 'Type', type: 'text' }, { key: 'section_id', label: 'Section', type: 'select', options: secOpts, rerender: true }, { key: 'description', label: 'Description', type: 'textarea' }],
          onDelete: (it) => remove(S.components_2, it) }),
        h('button', { class: 'small', onclick: () => { const c = { id: nextId(S.components_2, 'id', 'c'), section_id: s.id, name: 'New component', type: 'other', description: '', bbox: { ...s.bbox } }; S.components_2.push(c); ui.drawFor = c; save(); render(); } }, `+ Add component to ${s.name}`),
      ]),
      actions(regenerate(2), h('span', { class: 'spacer' }), h('button', { class: 'primary', disabled: ui.busy || !S.components_2.length, onclick: () => enterStage(3) }, 'Analyze components →')),
    ];
  },
  // 3: component analyses
  () => [
    ...header('Component analyses', ['[model_1 generate]~', '(component_analyses_1)*', '[human modify]', '(component_analyses_2)*']),
    taskRef(),
    h('p', { class: 'hint' }, 'model_1 described what each component does and how it looks. Correct anything it got wrong.'),
    S.sections_2.map((s) => [
      h('div', { class: 'group-title' }, `${s.id} · ${s.name}`),
      recordList({ items: S.component_analyses_2.filter((c) => c.section_id === s.id), idKey: 'component_id', titleKey: 'component_name',
        fields: [{ key: 'function', label: 'Function', type: 'textarea' }, relField, { key: 'observations', label: 'Observations', type: 'textarea' }] }),
    ]),
    actions(regenerate(3), h('span', { class: 'spacer' }), next(4, 'Compose section analyses →')),
  ],
  // 4: section analyses
  () => [
    ...header('Section analyses', ['[model_1 compose]~', '(section_analyses_1)*', '[human modify]', '(section_analyses_2)*']),
    taskRef(),
    recordList({ items: S.section_analyses_2, idKey: 'section_id', titleKey: 'section_name',
      fields: [{ key: 'purpose', label: 'Purpose', type: 'textarea' }, { key: 'summary', label: 'Summary', type: 'textarea' }, { key: 'layout_notes', label: 'Layout', type: 'textarea' }] }),
    h('details', {}, h('summary', {}, `Component analyses (${S.component_analyses_2.length})`), componentAnalysesRef()),
    actions(regenerate(4), h('span', { class: 'spacer' }), h('button', { class: 'primary', onclick: () => { S.stage = 5; save(); render(); } }, 'Set priorities →')),
  ],
  // 5: [human specify] -> default_guidelines_1* + priorities_1
  () => [
    ...header('Priorities', ['[human specify]', '(default_guidelines_1)* + (priorities_1)']),
    taskRef(),
    h('p', {}, 'Tell model_2 what matters most in this critique. It will tailor the default guidelines below to this screen and your priorities.'),
    h('label', { class: 'f' }, 'Priorities'),
    h('textarea', { rows: 5, placeholder: 'e.g. Focus on first-time users on mobile; accessibility for low-vision users is critical; ignore branding.', value: S.priorities_1, oninput: (e) => { S.priorities_1 = e.target.value; save(); } }),
    h('details', { open: true }, h('summary', {}, `Default guidelines (${default_guidelines.length})`), guidelineRefList(default_guidelines)),
    h('details', {}, h('summary', {}, 'Section & component analyses'), sectionAnalysesRef(), componentAnalysesRef()),
    actions(h('span', { class: 'spacer' }), next(6, 'Compose guidelines →')),
  ],
  // 6: guidelines_1* + guideline_notes_1 (loop with [model_2 modify]~)
  () => {
    const rounds = S.guideline_rounds;
    return [
      ...header('Guidelines', ['[model_2 compose]~', '(guidelines_1)*', '[human specify]', '(guideline_notes_1)', '[model_2 modify]~', '(guidelines_1)*']),
      taskRef(),
      h('div', { class: 'round' }, `Round ${rounds.length}`),
      recordList({ items: S.guidelines_1, titleKey: 'title', editable: false, cardClass: (g) => `sev-${g.priority}`,
        fields: [{ key: 'description', label: 'Description', type: 'ro' }, { key: 'rationale', label: 'Rationale', type: 'ro' }],
        extra: (g) => h('div', {}, h('span', { class: 'chip' }, `priority: ${g.priority}`), ...(g.derived_from || []).map((d) => h('span', { class: 'chip' }, `from ${d} ${default_guidelines.find((x) => x.id === d)?.title || ''}`))) }),
      h('label', { class: 'f' }, 'Notes for model_2 (how should the guidelines change?)'),
      h('textarea', { rows: 3, value: S.guideline_notes_1, placeholder: 'e.g. Merge g2 and g5; add a guideline about error messages in the form.', oninput: (e) => { S.guideline_notes_1 = e.target.value; save(); $('#revise').disabled = !S.guideline_notes_1.trim(); } }),
      rounds.length > 1 ? h('details', {}, h('summary', {}, `Earlier rounds (${rounds.length - 1})`),
        rounds.slice(0, -1).map((r, i) => h('div', { class: 'card' }, h('div', { class: 'round' }, `Round ${i + 1}${rounds[i + 1].notes ? ` — then notes: “${rounds[i + 1].notes}”` : ''}`),
          r.guidelines.map((g) => h('div', {}, h('strong', {}, `${g.id} ${g.title}`), ` — ${g.description}`)),
          h('button', { class: 'small', onclick: () => { if (confirm(`Restore round ${i + 1}?`)) { S.guidelines_1 = clone(r.guidelines); S.guideline_rounds.push({ guidelines: S.guidelines_1, notes: `(restored round ${i + 1})` }); save(); render(); } } }, 'Restore this round')))) : null,
      actions(
        h('button', { id: 'revise', disabled: ui.busy || !S.guideline_notes_1.trim(), onclick: reviseGuidelines }, '↻ Revise guidelines with notes'),
        regenerate(6), h('span', { class: 'spacer' }), next(7, 'Evaluate sections →')),
    ];
  },
  // 7: section gaps
  () => [
    ...header('Section gaps', ['[model_2 evaluate]~', '(section_gaps_1)*', '[human modify]', '(section_gaps_2)*']),
    taskRef(),
    h('p', { class: 'hint' }, 'Where each section falls short of the guidelines. Edit, delete false positives, or add gaps the model missed.'),
    S.section_analyses_2.map((s) => [
      h('div', { class: 'group-title' }, `${s.section_id} · ${s.section_name}`),
      recordList({ items: S.section_gaps_2.filter((g) => g.section_id === s.section_id), titleKey: 'title', cardClass: (g) => `sev-${g.severity}`,
        fields: [guidelineField, sevField, { key: 'description', label: 'Gap', type: 'textarea' }, { key: 'evidence', label: 'Evidence', type: 'textarea' }],
        onDelete: (it) => remove(S.section_gaps_2, it) }),
      h('button', { class: 'small', onclick: () => { S.section_gaps_2.push({ id: nextId(S.section_gaps_2, 'id', 'sg'), section_id: s.section_id, section_name: s.section_name, guideline_id: '', title: 'New gap', description: '', evidence: '', severity: 'medium' }); save(); render(); } }, `+ Add gap in ${s.section_name}`),
    ]),
    h('details', {}, h('summary', {}, `Guidelines (${S.guidelines_1.length})`), guidelineRefList(S.guidelines_1)),
    actions(regenerate(7), h('span', { class: 'spacer' }), next(8, 'Evaluate components →')),
  ],
  // 8: component gaps (+ root causes appear while critiques are generated)
  () => {
    const compOpts = () => S.component_analyses_2.map((c) => [c.component_id, `${c.component_id} · ${c.component_name}`]);
    return [
      ...header('Component gaps', ['[model_2 evaluate]~', '(component_gaps_1)*', '[human modify]', '(component_gaps_2)*']),
      taskRef(),
      h('p', { class: 'hint' }, 'Component-level gaps, linked to the section gaps they explain. Hover a card to see the component on the screenshot.'),
      recordList({ items: S.component_gaps_2, titleKey: 'title', cardClass: (g) => `sev-${g.severity}`,
        fields: [
          { key: 'component_id', label: 'Component', type: 'select', options: compOpts, rerender: true, onChange: (g) => { const c = S.component_analyses_2.find((x) => x.component_id === g.component_id); g.component_name = c.component_name; g.section_id = c.section_id; } },
          guidelineField, sevField, { key: 'description', label: 'Gap', type: 'textarea' }, { key: 'evidence', label: 'Evidence', type: 'textarea' }],
        onDelete: (it) => remove(S.component_gaps_2, it),
        extra: (g) => h('div', {}, ...(g.related_section_gap_ids || []).map((id) => h('span', { class: 'chip' }, `↑ ${id} ${S.section_gaps_2.find((x) => x.id === id)?.title || ''}`))) }),
      h('button', { class: 'small', onclick: () => { const c = S.component_analyses_2[0]; S.component_gaps_2.push({ id: nextId(S.component_gaps_2, 'id', 'cg'), component_id: c.component_id, component_name: c.component_name, section_id: c.section_id, guideline_id: '', title: 'New gap', description: '', evidence: '', severity: 'medium', related_section_gap_ids: [] }); save(); render(); } }, '+ Add component gap'),
      h('details', {}, h('summary', {}, `Section gaps (${S.section_gaps_2.length})`), S.section_gaps_2.map((g) => h('div', { class: `card sev-${g.severity}`, 'data-id': g.id, onmouseenter: () => { ui.hover = g.id; renderCanvas(); } }, h('strong', {}, `${g.id} · ${g.title}`), ` (${g.section_name}) — ${g.description}`))),
      S.root_causes_1 ? h('div', {}, h('div', { class: 'group-title' }, 'Root causes (model_2 compose)'), S.root_causes_1.map((r) => h('div', { class: 'card' }, h('strong', {}, `${r.id} · ${r.title}`), h('div', {}, r.explanation), r.gap_ids.map((id) => h('span', { class: 'chip' }, id))))) : null,
      actions(regenerate(8), h('span', { class: 'spacer' }), next(9, 'Find root causes & write critiques →')),
    ];
  },
  // 9: critiques_1 -> [human modify] -> critiques_2
  () => [
    ...header('Critiques', ['[model_2 compose]~', '(root_causes_1)*', '[model_2 generate]~', '(critiques_1)*', '[human modify]', '(critiques_2)*']),
    h('p', { class: 'hint' }, 'Final critiques. Edit them, reorder by severity, delete or add, then export.'),
    recordList({ items: S.critiques_2, titleKey: 'title', cardClass: (c) => `critique sev-${c.severity}`,
      fields: [{ key: 'location', label: 'Location', type: 'text' }, { key: 'guideline', label: 'Guideline', type: 'text' }, sevField,
        { key: 'problem', label: 'Problem', type: 'textarea' }, { key: 'suggestion', label: 'Suggestion', type: 'textarea' }],
      onDelete: (it) => remove(S.critiques_2, it) }),
    actions(
      h('button', { onclick: () => { S.critiques_2.push({ id: nextId(S.critiques_2, 'id', 'k'), title: 'New critique', location: '', problem: '', guideline: '', severity: 'medium', suggestion: '' }); save(); render(); } }, '+ Add critique'),
      h('button', { onclick: () => { const o = { high: 0, medium: 1, low: 2 }; S.critiques_2.sort((a, b) => o[a.severity] - o[b.severity]); save(); render(); } }, 'Sort by severity'),
      regenerate(9), h('span', { class: 'spacer' }),
      h('button', { onclick: () => download('critiques.md', critiquesMarkdown(), 'text/markdown') }, 'Export Markdown'),
      h('button', { class: 'primary', onclick: () => download('critiques.json', JSON.stringify(S.critiques_2, null, 2), 'application/json') }, 'Export JSON')),
  ],
];

async function reviseGuidelines() {
  try {
    const g = await runStep('modifyGuidelines', 'model_2 revising guidelines');
    S.guideline_rounds.push({ guidelines: g, notes: S.guideline_notes_1 });
    S.guidelines_1 = g; S.guideline_notes_1 = ''; save();
  } catch { /* shown */ }
  render();
}

function guidelineRefList(list) {
  return h('div', { class: 'ref-list' }, list.map((g) => h('div', {}, h('strong', {}, `${g.id} · ${g.title}`), ' — ', g.description)));
}
function sectionAnalysesRef() {
  return h('div', { class: 'ref-list' }, S.section_analyses_2.map((s) => h('div', {}, h('strong', {}, s.section_name), ' — ', s.purpose)));
}
function componentAnalysesRef() {
  return h('div', { class: 'ref-list' }, S.component_analyses_2.map((c) => h('div', { onmouseenter: () => { ui.hover = c.component_id; renderCanvas(); } }, h('strong', {}, c.component_name), ` (${c.task_relevance}) — `, c.function)));
}
function critiquesMarkdown() {
  return `# Design critiques\n\n` + S.critiques_2.map((c, i) => `## ${i + 1}. ${c.title} (${c.severity})\n\n**Location:** ${c.location}  \n**Guideline:** ${c.guideline}\n\n${c.problem}\n\n**Suggestion:** ${c.suggestion}\n`).join('\n');
}
function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
}

// ---------------- render ----------------
function render() {
  const stepper = $('#stepper');
  stepper.innerHTML = '';
  STAGES.forEach((st, i) => stepper.append(h('button', {
    class: `st ${i === S.stage ? 'cur' : i < S.stage ? 'done' : ''}`, disabled: i > S.stage || ui.busy,
    title: i < S.stage ? 'Go back to this step' : st.actor, onclick: () => reopen(i),
  }, `${i + 1}. ${st.title}`, h('span', { class: 'actor' }, st.actor.split(' ')[0]))));
  // The final state holds only critiques: no screenshot view.
  $('main').classList.toggle('no-canvas', S.stage === 9);
  renderCanvas();
  const panel = $('#panel');
  const scroll = panel.scrollTop;
  panel.innerHTML = '';
  if (ui.error) panel.append(h('div', { class: 'error' }, ui.error, ' ', h('button', { class: 'small', onclick: () => { ui.error = ''; render(); } }, 'Dismiss')));
  panel.append(...PANELS[S.stage]().flat(Infinity).filter(Boolean));
  panel.scrollTop = scroll;
}

$('#reset').addEventListener('click', () => {
  if (!confirm('Start a new session? The current one will be discarded.')) return;
  S = clone(EMPTY); ui = { selected: null, hover: null, drawFor: null, error: '', busy: false }; save(); render();
});

fetch('/api/default-guidelines').then((r) => r.json()).then((g) => { default_guidelines = g; render(); });
render();
