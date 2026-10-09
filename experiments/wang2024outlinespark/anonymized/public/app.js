// Frontend for System X. State names follow the design identifiers (see README).
const $ = (s) => document.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
};
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const PALETTE = ['#2a6f97', '#c26a2c', '#4b8b3b', '#8e5aa8', '#b8434e'];

let S = null;                       // server state
const ui = {
  mapSelection: new Set(),          // r15 (selection records, docIds)
  activeTask: null,                 // assignment shown in the detail panel
  pending: new Map(),               // P5 human edits to r11 before applying: taskId → {categoryId, evidence}
};

/* ---------------- API ---------------- */
async function api(method, url, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(url, { method, body: isForm ? body : body && JSON.stringify(body), headers: isForm || !body ? {} : { 'Content-Type': 'application/json' } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

let pollTimer = null;
async function run(label, fn) {
  setStatus(`${label}…`);
  document.body.classList.add('busy');
  pollTimer = setInterval(async () => { try { S = { ...(await api('GET', '/api/state')), busy: label }; render(); } catch {} }, 2500);
  try {
    const data = await fn();
    S = data; render();
    if (data.errors?.length) setStatus(`Done with errors: ${data.errors.join('; ')}`, true);
    else setStatus('');
    return data;
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    clearInterval(pollTimer);
    document.body.classList.remove('busy');
  }
}
function setStatus(msg, err = false) { const s = $('#status'); s.textContent = msg; s.classList.toggle('err', err); }

/* ---------------- render ---------------- */
const docTitle = (id) => S.documents.find((d) => d.id === id)?.title || id;
const nodeLabel = (id) => S.schema.nodes.find((n) => n.id === id)?.label || 'Unassigned';
const dims = () => S.schema.nodes.filter((n) => n.kind === 'dimension');
const kids = (id) => S.schema.nodes.filter((n) => n.parentId === id);
const docColor = (docId) => {
  const p = S.overviewMap?.points.find((x) => x.docId === docId);
  return p ? PALETTE[p.cluster % PALETTE.length] : '#777';
};

function render() {
  for (const id of [...ui.mapSelection]) if (!S.documents.some((d) => d.id === id)) ui.mapSelection.delete(id);
  renderDocs(); renderMap(); renderSchema(); renderSuggestions(); renderCodeForm(); renderCharts(); renderDetail();
  if (S.busy) setStatus(`${S.busy}…`);
}

/* r1 + r2 */
function renderDocs() {
  const ul = $('#doc-list'); ul.replaceChildren();
  for (const d of S.documents) {
    const ex = S.extracts[d.id];
    ul.append(h('li', { class: ui.mapSelection.has(d.id) ? 'sel' : '' },
      h('div', { class: 'title' }, h('span', { style: `width:9px;height:9px;border-radius:50%;background:${ex ? docColor(d.id) : '#ccc'}` }), d.title,
        d.images.length ? h('span', { class: 'badge' }, `${d.images.length} img`) : null,
        h('button', { class: 'tiny ghost x', title: 'Remove document', onclick: () => run('Removing', () => api('DELETE', `/api/documents/${d.id}`)) }, '✕')),
      d.images.length ? h('div', {}, d.images.map((i) => h('img', { src: `/uploads/${i.file}`, alt: i.name, title: i.name }))) : null,
      h('div', { class: 'summary' }, ex ? ex.summary : 'Not extracted yet'),
      ex ? h('div', { class: 'tags' }, ex.concepts.map((c) => h('span', { class: 'tag' }, c))) : null));
  }
  if (!S.documents.length) ul.append(h('li', { class: 'hint' }, 'No documents. Upload files or load the samples.'));
  $('#btn-extract').disabled = !S.documents.length;
}

/* r3 overview map with click/brush selection → r15 */
function renderMap() {
  const box = $('#map'); box.replaceChildren();
  const map = S.overviewMap;
  if (!map?.points.length) { box.append(h('p', { class: 'hint' }, 'Run “Extract & map” to place documents.')); renderMapSelection(); return; }
  const W = 520, H = 340, pad = 26;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  const X = (x) => pad + x * (W - 2 * pad), Y = (y) => pad + (1 - y) * (H - 2 * pad);
  for (const c of map.clusters) {
    const pts = map.points.filter((p) => p.cluster === c.id);
    const cx = pts.reduce((s, p) => s + X(p.x), 0) / pts.length, cy = Math.min(...pts.map((p) => Y(p.y))) - 14;
    const t = svgEl('text', { x: Math.min(W - 80, Math.max(4, cx - 40)), y: Math.max(12, cy), class: 'cluster-label', fill: PALETTE[c.id % 5] });
    t.textContent = c.label; svg.append(t);
  }
  for (const p of map.points) {
    const g = svgEl('g', { class: `pt ${ui.mapSelection.has(p.docId) ? 'sel' : ''}` });
    const c = svgEl('circle', { cx: X(p.x), cy: Y(p.y), r: 7, fill: PALETTE[p.cluster % 5] });
    const title = svgEl('title'); title.textContent = `${p.title}\n${S.extracts[p.docId]?.summary || ''}`;
    const lbl = svgEl('text', { x: X(p.x) + 9, y: Y(p.y) + 4, 'font-size': 10, fill: '#333' }); lbl.textContent = p.title.slice(0, 28);
    c.append(title); g.append(c, lbl);
    g.addEventListener('mousedown', (e) => e.stopPropagation());
    g.addEventListener('click', (e) => {
      if (!e.shiftKey && !e.metaKey) { const had = ui.mapSelection.has(p.docId) && ui.mapSelection.size === 1; ui.mapSelection.clear(); if (!had) ui.mapSelection.add(p.docId); }
      else ui.mapSelection.has(p.docId) ? ui.mapSelection.delete(p.docId) : ui.mapSelection.add(p.docId);
      render();
    });
    svg.append(g);
  }
  // brush
  let start = null; const rect = svgEl('rect', { fill: 'rgba(42,111,151,.12)', stroke: '#2a6f97', 'stroke-dasharray': '4 3', visibility: 'hidden' });
  svg.append(rect);
  const pt = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  svg.addEventListener('mousedown', (e) => { start = pt(e); rect.setAttribute('visibility', 'visible'); });
  svg.addEventListener('mousemove', (e) => {
    if (!start) return; const [x, y] = pt(e);
    rect.setAttribute('x', Math.min(x, start[0])); rect.setAttribute('y', Math.min(y, start[1]));
    rect.setAttribute('width', Math.abs(x - start[0])); rect.setAttribute('height', Math.abs(y - start[1]));
  });
  const end = (e) => {
    if (!start) return; const [x, y] = pt(e);
    const [x0, x1] = [Math.min(x, start[0]), Math.max(x, start[0])], [y0, y1] = [Math.min(y, start[1]), Math.max(y, start[1])];
    start = null; rect.setAttribute('visibility', 'hidden');
    if (x1 - x0 < 4 && y1 - y0 < 4) { if (!e.shiftKey) { ui.mapSelection.clear(); render(); } return; }
    if (!e.shiftKey) ui.mapSelection.clear();
    for (const p of map.points) if (X(p.x) >= x0 && X(p.x) <= x1 && Y(p.y) >= y0 && Y(p.y) <= y1) ui.mapSelection.add(p.docId);
    render();
  };
  svg.addEventListener('mouseup', end); svg.addEventListener('mouseleave', end);
  box.append(svg);
  renderMapSelection();
}

function renderMapSelection() {
  const box = $('#map-selection'); box.replaceChildren();
  if (!ui.mapSelection.size) { box.append(h('span', { class: 'hint' }, 'Nothing selected.')); return; }
  box.append(
    h('div', {}, h('b', {}, `${ui.mapSelection.size} selected: `), [...ui.mapSelection].map(docTitle).join(' · ')),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: writeReport }, 'Write report ', h('small', {}, 'P8')),
      h('button', { class: 'ghost', onclick: () => { ui.mapSelection.clear(); render(); } }, 'Clear'),
      S.report ? h('button', { class: 'ghost', onclick: showReport }, 'Last report') : null));
}

/* r4 schema outline editor (P2 specify, P6 modify) */
let dragNode = null;
function editable(text, onSave) {
  const span = h('span', { class: 'lbl', title: 'Double-click to rename' }, text);
  span.addEventListener('dblclick', () => {
    const inp = h('input', { value: text, style: 'width:150px' });
    const done = (ok) => { if (ok && inp.value.trim() && inp.value.trim() !== text) onSave(inp.value.trim()); else span.replaceWith(editable(text, onSave)); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
    span.replaceWith(inp); inp.focus(); inp.select();
  });
  return span;
}
const schemaEdit = (edit) => run('Updating schema', () => api('POST', '/api/schema/edit', { edit }));

function renderSchema() {
  $('#schema-version').textContent = S.schema.version;
  const root = h('ul');
  for (const dim of dims()) {
    const dimNode = h('span', { class: 'node dimension' },
      editable(dim.label, (label) => schemaEdit({ op: 'rename', id: dim.id, label })),
      h('button', { class: 'tiny ghost', title: 'Delete dimension', onclick: () => confirm(`Delete "${dim.label}" and its categories?`) && schemaEdit({ op: 'delete', id: dim.id }) }, '✕'));
    dropTarget(dimNode, (n) => n.parentId !== dim.id && schemaEdit({ op: 'move', id: n.id, parentId: dim.id }));
    const catList = h('ul');
    for (const cat of kids(dim.id)) {
      const cn = h('span', { class: 'node category', draggable: 'true' },
        editable(cat.label, (label) => schemaEdit({ op: 'rename', id: cat.id, label })),
        cat.description ? h('span', { class: 'desc' }, cat.description) : null,
        h('button', { class: 'tiny ghost', title: 'Delete category', onclick: () => schemaEdit({ op: 'delete', id: cat.id }) }, '✕'));
      cn.addEventListener('dragstart', () => (dragNode = cat));
      dropTarget(cn, (n) => n.id !== cat.id && n.parentId === cat.parentId && confirm(`Merge "${n.label}" into "${cat.label}"?`) && schemaEdit({ op: 'merge', id: n.id, intoId: cat.id }));
      catList.append(h('li', {}, cn));
    }
    const inp = h('input', { placeholder: 'add category…' });
    const add = () => inp.value.trim() && schemaEdit({ op: 'add', parentId: dim.id, label: inp.value.trim() });
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && add());
    catList.append(h('li', { class: 'add-cat' }, inp, h('button', { class: 'tiny', onclick: add }, '+')));
    root.append(h('li', {}, dimNode, catList));
  }
  if (!dims().length) root.append(h('li', { class: 'hint' }, 'Empty schema. Add a dimension (a facet the documents differ on) or ask for suggestions.'));
  $('#schema').replaceChildren(root);
}
function dropTarget(el, onDrop) {
  el.addEventListener('dragover', (e) => { if (dragNode) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const n = dragNode; dragNode = null; if (n) onDrop(n); });
}

/* P3: r5 candidates, r6 criteria, r7 shortlist, r8 pick */
function renderSuggestions() {
  const cl = $('#candidates'); cl.replaceChildren();
  for (const c of S.candidates) {
    cl.append(h('li', {}, h('span', { class: 'k' }, c.kind === 'dimension' ? 'dimension' : `category in ${nodeLabel(c.parentId)}`), ' ', h('b', {}, c.text), h('div', { class: 'hint' }, c.rationale)));
  }
  const form = $('#criteria-form');
  form.hidden = !S.candidates.length;
  const target = form.elements.targetId; const cur = target.value;
  target.replaceChildren(h('option', { value: 'any' }, 'anywhere'), h('option', { value: 'root' }, 'schema root (new dimension)'), ...dims().map((d) => h('option', { value: d.id }, d.label)));
  if ([...target.options].some((o) => o.value === cur)) target.value = cur;
  const sl = $('#shortlist'); sl.replaceChildren();
  if (S.shortlist.length) sl.append(h('h3', {}, 'Shortlist ', h('small', {}, 'r7 — pick one to add (r8)')));
  for (const s of S.shortlist) {
    sl.append(h('li', {},
      h('div', {}, h('span', { class: 'k' }, s.kind === 'dimension' ? 'dimension' : `category in ${nodeLabel(s.parentId)}`), ' ', h('b', {}, s.text), h('div', { class: 'hint' }, s.reason)),
      h('button', { class: 'primary', onclick: () => run('Adding to schema', () => api('POST', '/api/p3/accept', { candidateId: s.candidateId })) }, 'Add')));
  }
  if (S.criteria && !S.shortlist.length) sl.append(h('li', { class: 'hint' }, 'No candidate met the criteria.'));
}

/* r9 coding request form */
function renderCodeForm() {
  const box = $('#code-dims'); const checked = new Set([...box.querySelectorAll('input:checked')].map((i) => i.value));
  box.replaceChildren();
  for (const d of dims()) {
    const n = kids(d.id).length;
    box.append(h('label', {}, h('input', { type: 'checkbox', value: d.id, checked: checked.has(d.id) || (!checked.size && n > 0), disabled: !n }), `${d.label} (${n})`));
  }
  if (!dims().length) box.append(h('span', { class: 'hint' }, 'Add dimensions with categories to the schema first.'));
}

/* r14 charts (P7 direct editing) with r11 chips */
let dragBar = null;
const chartEdit = (edit) => run('Updating schema from chart', () => api('POST', '/api/charts/edit', { edit }));
function renderCharts() {
  $('#charts-version').textContent = S.chartsVersion;
  const box = $('#charts'); box.replaceChildren();
  if (!S.charts.length) { box.append(h('p', { class: 'hint' }, 'No coded dimensions yet.')); return; }
  for (const chart of S.charts) {
    const title = editable(chart.label, (label) => chartEdit({ op: 'renameChart', dimensionId: chart.dimensionId, label }));
    const el = h('div', { class: 'chart' }, h('h3', {}, title, ' ', h('small', {}, `${chart.bars.reduce((s, b) => s + b.docIds.length, 0)} docs`)));
    const ids = chart.bars.filter((b) => b.categoryId).map((b) => b.categoryId);
    chart.bars.forEach((bar) => {
      const i = ids.indexOf(bar.categoryId);
      const move = (dir) => { const o = [...ids]; [o[i], o[i + dir]] = [o[i + dir], o[i]]; chartEdit({ op: 'reorderBars', dimensionId: chart.dimensionId, order: o }); };
      const lbl = bar.categoryId ? editable(bar.label, (label) => chartEdit({ op: 'renameBar', categoryId: bar.categoryId, label })) : h('span', { class: 'lbl' }, h('i', {}, bar.label));
      const row = h('div', { class: 'bar-row' },
        h('div', { class: 'arrows' }, bar.categoryId ? [h('button', { disabled: i <= 0, onclick: () => move(-1), title: 'Move up' }, '▲'), h('button', { disabled: i >= ids.length - 1, onclick: () => move(1), title: 'Move down' }, '▼')] : null),
        lbl,
        h('div', { class: 'bar' }, bar.docIds.map((docId) => chip(docId, chart.dimensionId))));
      if (bar.categoryId) {
        lbl.setAttribute('draggable', 'true');
        lbl.addEventListener('dragstart', () => (dragBar = { ...bar, dimensionId: chart.dimensionId }));
        row.addEventListener('dragover', (e) => { if (dragBar && dragBar.dimensionId === chart.dimensionId && dragBar.categoryId !== bar.categoryId) { e.preventDefault(); row.classList.add('drop'); } });
        row.addEventListener('dragleave', () => row.classList.remove('drop'));
        row.addEventListener('drop', (e) => {
          e.preventDefault(); row.classList.remove('drop'); const from = dragBar; dragBar = null;
          if (from && confirm(`Merge "${from.label}" into "${bar.label}"? This also merges them in the schema.`)) chartEdit({ op: 'mergeBars', fromId: from.categoryId, intoId: bar.categoryId });
        });
      }
      el.append(row);
    });
    box.append(el);
  }
}
function chip(docId, dimensionId) {
  const a = S.assignments.find((x) => x.docId === docId && x.dimensionId === dimensionId);
  const cls = ['chip'];
  if (ui.mapSelection.size && !ui.mapSelection.has(docId)) cls.push('dim');
  if (ui.activeTask === a?.taskId) cls.push('active');
  if (a && !a.evidenceVerified) cls.push('unverified');
  if (a?.modified) cls.push('edited');
  if (a && ui.pending.has(a.taskId)) cls.push('edited');
  return h('span', { class: cls.join(' '), style: `background:${docColor(docId)}`, title: `${docTitle(docId)}${a && !a.evidenceVerified ? '\n(evidence not found verbatim in document)' : ''}`,
    onclick: () => { ui.activeTask = a?.taskId; render(); $('#detail-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } }, docTitle(docId).split(' ').slice(0, 2).join(' '));
}

/* r11 + r12 + r13 detail with P5 editing */
function renderDetail() {
  const panel = $('#detail-panel');
  const a = S.assignments.find((x) => x.taskId === ui.activeTask);
  panel.hidden = !a && !ui.pending.size;
  $('#btn-apply').disabled = !ui.pending.size;
  $('#pending-count').textContent = ui.pending.size ? `${ui.pending.size} pending edit${ui.pending.size > 1 ? 's' : ''}` : '';
  const box = $('#detail'); box.replaceChildren();
  if (!a) return;
  const p = ui.pending.get(a.taskId) || {};
  const conf = S.confidences[a.taskId];
  const catSel = h('select', {}, h('option', { value: '' }, '— none —'), kids(a.dimensionId).map((c) => h('option', { value: c.id }, c.label)));
  catSel.value = (p.categoryId !== undefined ? p.categoryId : a.categoryId) || '';
  const ev = h('textarea', { rows: 3 }); ev.value = p.evidence !== undefined ? p.evidence : a.evidence;
  const stage = () => { ui.pending.set(a.taskId, { taskId: a.taskId, categoryId: catSel.value || null, evidence: ev.value }); renderDetail(); renderCharts(); };
  catSel.addEventListener('change', stage); ev.addEventListener('change', stage);
  box.append(
    h('div', { class: 'field' }, h('b', {}, docTitle(a.docId)), ' · ', nodeLabel(a.dimensionId)),
    h('div', { class: 'field' }, 'Category ', catSel),
    h('div', { class: 'field' }, 'Evidence ', a.evidenceVerified ? h('span', { class: 'ok' }, '✓ found in document') : h('span', { class: 'warn' }, '⚠ not found verbatim in document'), ev),
    h('div', { class: 'field' }, 'Model confidence ', conf != null
      ? [h('span', { class: 'conf-wrap' }, h('span', { class: 'conf', style: `width:${Math.round(conf * 100)}px` })), conf.toFixed(2)]
      : h('i', {}, a.modified ? 'set by analyst' : '—')),
    h('div', { class: 'field' }, 'Rationale ', h('small', {}, a.modified ? 'r13_2' : 'r13_1'), h('div', {}, S.rationales[a.taskId] || h('i', {}, 'none'))));
}

/* ---------------- report (P8) ---------------- */
async function writeReport() {
  const data = await run('Writing report', () => api('POST', '/api/p8/report', { docIds: [...ui.mapSelection] }));
  if (data) showReport();
}
function mdToHtml(md) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return md.split('\n').map((l) => {
    const t = esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (l.startsWith('# ')) return `<h2>${t.slice(2)}</h2>`;
    if (l.startsWith('## ')) return `<h3>${t.slice(3)}</h3>`;
    if (l.startsWith('- ')) return `<li>${t.slice(2)}</li>`;
    return l.trim() ? `<p>${t}</p>` : '';
  }).join('');
}
function showReport() {
  $('#report-figure').innerHTML = S.report.figureSvg; // server-generated SVG with escaped labels
  $('#report-text').innerHTML = mdToHtml(S.report.text);
  $('#report-dialog').showModal();
}
function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click();
}

/* ---------------- wiring ---------------- */
$('#file-input').addEventListener('change', (e) => {
  const fd = new FormData(); for (const f of e.target.files) fd.append('files', f);
  e.target.value = '';
  run('Uploading', () => api('POST', '/api/documents', fd));
});
$('#btn-samples').onclick = () => run('Loading samples', () => api('POST', '/api/samples'));
$('#btn-add-text').onclick = () => $('#text-dialog').showModal();
$('#text-dialog').addEventListener('close', () => {
  const f = $('#text-form');
  if ($('#text-dialog').returnValue === 'ok') run('Adding', () => api('POST', '/api/documents/text', { title: f.title.value, text: f.text.value }));
  f.reset();
});
$('#btn-extract').onclick = () => run('Extracting documents (P1)', () => api('POST', '/api/p1/extract', {}));
$('#btn-add-dim').onclick = () => { const v = $('#new-dim').value.trim(); if (v) { $('#new-dim').value = ''; schemaEdit({ op: 'add', parentId: 'root', label: v }); } };
$('#new-dim').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btn-add-dim').click());
$('#btn-candidates').onclick = () => run('Proposing candidates (P3)', () => api('POST', '/api/p3/candidates'));
$('#criteria-form').addEventListener('submit', (e) => {
  e.preventDefault(); const f = e.target;
  run('Shortlisting (P3)', () => api('POST', '/api/p3/shortlist', { criteria: { focus: f.focus.value, kind: f.kind.value, targetId: f.targetId.value, max: f.max.value } }));
});
$('#code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const dimensionIds = [...$('#code-dims').querySelectorAll('input:checked')].map((i) => i.value);
  const scope = e.target.scope.value;
  if (scope === 'selected' && !ui.mapSelection.size) return setStatus('Select documents on the map first', true);
  run('Coding documents (P4)', () => api('POST', '/api/p4/code', { dimensionIds, docIds: scope === 'selected' ? [...ui.mapSelection] : [] }));
});
$('#btn-apply').onclick = async () => {
  const changes = [...ui.pending.values()];
  const data = await run('Re-explaining edits (P5)', () => api('POST', '/api/p5/assignments', { changes }));
  if (data) { ui.pending.clear(); render(); }
};
$('#btn-close-report').onclick = () => $('#report-dialog').close();
$('#btn-dl-md').onclick = () => download('report.md', S.report.text, 'text/markdown');
$('#btn-dl-svg').onclick = () => download('figure.svg', S.report.figureSvg, 'image/svg+xml');
$('#btn-reset').onclick = () => confirm('Delete all documents, schema and results?') && run('Resetting', () => api('POST', '/api/reset'));

api('GET', '/api/state').then((d) => { S = d; render(); }).catch((e) => setStatus(e.message, true));
