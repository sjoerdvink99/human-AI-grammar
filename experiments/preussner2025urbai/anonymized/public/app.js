// System X front end. Names follow design.json: r1 brief, r2 sourceImage, r3 attributes,
// r4 ratings, r5 region, r6 editRequest, r7 versions, r8 checks, r9 suggestions,
// r10 refineRequest, r11 spec, r12 library, r13 fitLabels, r14 final, r15 verdict, r16 comments.
import { svgImg, svgUrl, viewBoxOf, readImageFile } from './svgutil.js';
import { SvgEditor } from './editor.js';

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};

let S = { project: null, library: [], facets: [], purposes: [], formats: [] };
let view = null;              // 'source' | 'design' (Edit tab stage)
let selectedLibraryId = null; // P4 selection before committing
let jobRunning = false;

// ------------------------------------------------------------------ API
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
async function refresh() {
  S = await api('GET', '/api/state');
  render();
}
function status(msg, kind = '') {
  const s = $('#status');
  s.textContent = msg || '';
  s.className = kind;
  if (msg && kind !== 'busy') setTimeout(() => { if (s.textContent === msg) s.textContent = ''; }, 6000);
}
async function act(fn) {
  try { await fn(); } catch (e) { status(e.message, 'error'); }
}

/** Run a server job (a ~ generative step) and show its step-by-step progress. */
async function runJob(url, box, body) {
  if (jobRunning) return;
  jobRunning = true;
  render();
  box.hidden = false;
  try {
    const { jobId } = await api('POST', url, body);
    let job;
    do {
      await new Promise(r => setTimeout(r, 800));
      job = await api('GET', '/api/jobs/' + jobId);
      box.replaceChildren(el('ul', { class: 'job-steps' }, job.steps.map((t, i) =>
        el('li', { class: job.status === 'error' && i === job.step ? 'err' : i < job.step || job.status === 'done' ? 'done' : i === job.step ? 'now' : '' }, t))));
    } while (job.status === 'running');
    if (job.status === 'error') throw new Error(job.error);
    box.hidden = true;
    return true;
  } catch (e) {
    box.append(el('div', { class: 'err' }, e.message, ' ', el('button', { class: 'ghost small', onclick: () => { box.hidden = true; } }, 'Dismiss')));
    status(e.message, 'error');
    return false;
  } finally {
    jobRunning = false;
    await refresh();
  }
}

// ------------------------------------------------------------------ tabs
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  render();
}));
$('#reset').addEventListener('click', () => act(async () => {
  if (!confirm('Start a new project? The library is kept.')) return;
  await api('POST', '/api/reset');
  view = null;
  await refresh();
}));

function setField(node, value) {
  if (document.activeElement !== node) node.value = value ?? '';
}

// ================================================================== render
function render() {
  if (!S.project) return;
  renderEdit();
  renderSpec();
  renderReview();
  document.querySelectorAll('button.primary, #extract').forEach(b => b.classList.toggle('busy', jobRunning));
}

const currentVersion = () => S.project.versions.find(v => v.id === S.project.currentVersionId) || null;

// ------------------------------------------------------------------ Edit tab (P1, P2)
function renderEdit() {
  const p = S.project;
  setField($('#brief'), p.brief);
  setField($('#edit-request'), p.editRequest);
  $('#source-name').textContent = p.sourceImage ? `Using: ${p.sourceName}` : 'No starting image yet.';
  $('#from-current').hidden = !currentVersion();

  // library thumbnails for picking r2
  $('#source-library').replaceChildren(...S.library.map(item =>
    el('button', { class: 'thumb', title: item.name, onclick: () => act(async () => {
      await api('POST', '/api/source', { libraryId: item.id }); view = 'source'; await refresh();
    }) }, svgImg(item.svg, item.name), el('span', {}, item.name))));

  // r3 -> r4: attribute chips with importance controls
  $('#extract').disabled = jobRunning || !p.sourceImage || !p.brief.trim();
  $('#ratings').replaceChildren(...p.ratings.map((r, i) => el('li', {},
    el('span', { class: 'chip facet-' + r.facet }, el('b', {}, r.facet), ' ', r.value),
    el('span', { class: 'stars', role: 'radiogroup', 'aria-label': `importance of ${r.value}` },
      [1, 2, 3, 4, 5].map(n => el('button', {
        class: r.importance === n ? 'on' : r.importance && n < r.importance ? 'lit' : '',
        title: `importance ${n}`,
        onclick: () => act(async () => {
          const ratings = p.ratings.map((x, j) => ({ importance: j === i ? n : x.importance }));
          S.project = (await api('PATCH', '/api/project', { ratings })).project; render();
        }),
      }, String(n)))))));

  // r5 region
  $('#region-info').textContent = p.region
    ? `x ${Math.round(p.region.x)}, y ${Math.round(p.region.y)}, ${Math.round(p.region.width)} × ${Math.round(p.region.height)}`
    : 'No region selected.';

  // modify readiness
  const why = !p.sourceImage ? 'Choose a starting image.' : !p.ratings.length ? 'Extract attributes first.'
    : p.ratings.some(r => r.importance == null) ? 'Rate every attribute.' : !p.region ? 'Drag a region on the image.'
    : !p.editRequest.trim() ? 'Describe the edit.' : '';
  $('#modify').disabled = jobRunning || !!why;
  $('#modify-why').textContent = why;

  // stage: starting image (region selection) or current design (P2)
  const cur = currentVersion();
  const designIsFresh = cur && cur.createdAt >= (p.sourceSetAt || 0);
  if (!view || (view === 'design' && !cur)) view = designIsFresh || p.compare ? 'design' : 'source';
  document.querySelectorAll('#view-toggle button').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
    b.disabled = b.dataset.view === 'design' ? !cur : !p.sourceImage;
  });
  $('#source-view').hidden = view !== 'source';
  $('#design-view').hidden = view !== 'design';
  $('#stage-title').textContent = view === 'source' ? 'Starting image — drag to select a region' : p.compare ? 'Compare and choose a version' : 'Current design';
  if (view === 'source') renderSourceCanvas();
  else renderDesignView();

  // version history
  $('#versions').replaceChildren(...p.versions.slice().reverse().map(v => el('li', {
    class: (v.id === p.currentVersionId ? 'current ' : '') + (p.compare?.candidateId === v.id ? 'candidate' : ''),
  },
    svgImg(v.svg, 'v' + v.n),
    el('div', {}, el('b', {}, `v${v.n}`), ' ', el('span', { class: 'muted' }, v.kind === 'region' ? 'region edit' : 'refinement'),
      el('div', { class: 'small' }, v.request),
      v.id === p.currentVersionId ? el('span', { class: 'tag' }, 'current')
        : el('button', { class: 'ghost small', disabled: jobRunning, onclick: () => selectVersion(v.id) }, 'Make current')))));
}

let sourceCanvasKey = null;
function renderSourceCanvas() {
  const p = S.project;
  const box = $('#source-canvas');
  if (!p.sourceImage) { box.replaceChildren(el('div', { class: 'empty' }, 'Upload or pick a starting image.')); sourceCanvasKey = null; return; }
  const key = p.sourceSetAt + ':' + p.sourceImage.length;
  if (sourceCanvasKey !== key) {
    sourceCanvasKey = key;
    box.replaceChildren(svgImg(p.sourceImage, 'starting image'), el('div', { class: 'region', hidden: true }));
    attachRegionSelector(box);
  }
  drawRegion(box, p.region);
}

function drawRegion(box, region) {
  const vb = viewBoxOf(S.project.sourceImage);
  const r = box.querySelector('.region');
  if (!region) { r.hidden = true; return; }
  r.hidden = false;
  Object.assign(r.style, {
    left: ((region.x - vb.x) / vb.width * 100) + '%', top: ((region.y - vb.y) / vb.height * 100) + '%',
    width: (region.width / vb.width * 100) + '%', height: (region.height / vb.height * 100) + '%',
  });
}

// P1 [human select]: drag a rectangle on the image -> r5 (in viewBox units)
function attachRegionSelector(box) {
  let start = null;
  const toVb = e => {
    const img = box.querySelector('img');
    const rect = img.getBoundingClientRect();
    const vb = viewBoxOf(S.project.sourceImage);
    const fx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x: vb.x + fx * vb.width, y: vb.y + fy * vb.height };
  };
  box.onpointerdown = e => { if (jobRunning) return; e.preventDefault(); box.setPointerCapture(e.pointerId); start = toVb(e); };
  box.onpointermove = e => {
    if (!start) return;
    const q = toVb(e);
    drawRegion(box, { x: Math.min(start.x, q.x), y: Math.min(start.y, q.y), width: Math.abs(q.x - start.x), height: Math.abs(q.y - start.y) });
  };
  box.onpointerup = e => {
    if (!start) return;
    const q = toVb(e);
    const region = { x: Math.min(start.x, q.x), y: Math.min(start.y, q.y), width: Math.abs(q.x - start.x), height: Math.abs(q.y - start.y) };
    start = null;
    act(async () => {
      S.project = (await api('PATCH', '/api/project', { region })).project;
      render();
    }).catch(() => {});
  };
}

function checksList(checks) {
  return el('ul', { class: 'checks' }, checks.map(c => el('li', { class: 'v-' + (c.verdict || 'none') },
    el('span', { class: 'verdict' }, c.verdict || 'not assessed'),
    el('span', {}, el('b', {}, c.facet), ' ', c.value, el('span', { class: 'muted' }, ` · importance ${c.importance}`)),
    el('div', { class: 'small muted' }, c.reason))));
}

function suggestionList(sugs) {
  return el('ul', { class: 'suggestions' }, sugs.map(s => el('li', {},
    el('button', { class: 'link', title: 'Use as refinement request', onclick: () => {
      $('#refine-request').value = s;
      api('PATCH', '/api/project', { refineRequest: s }).then(d => { S.project = d.project; render(); });
    } }, s))));
}

function versionCard(v, { choose } = {}) {
  return el('div', { class: 'version-card' },
    el('div', { class: 'canvas' }, svgImg(v.svg, 'version ' + v.n)),
    el('div', { class: 'meta' },
      el('h3', {}, `v${v.n} `, el('span', { class: 'muted' }, v.kind === 'region' ? 'region edit' : 'refinement')),
      v.summary ? el('p', { class: 'small' }, v.summary) : null,
      el('h4', {}, 'Attribute check ', el('small', {}, 'r8')), checksList(v.checks),
      el('h4', {}, 'Suggested next edits ', el('small', {}, 'r9')), suggestionList(v.suggestions),
      choose ? el('button', { class: 'primary', disabled: jobRunning, onclick: () => selectVersion(v.id) }, choose) : null));
}

function renderDesignView() {
  const p = S.project;
  const box = $('#design-view');
  const keepFocus = document.activeElement?.id === 'refine-request';
  const refine = el('div', { class: 'refine' },
    el('h3', {}, 'Refine the whole design ', el('small', {}, 'r10')),
    el('textarea', { id: 'refine-request', rows: 2, placeholder: 'e.g. Make the colours cooler, keep the layout' }),
    el('div', { class: 'row' },
      el('button', { class: 'primary', id: 'refine', disabled: jobRunning, onclick: () => doRefine() }, p.compare ? 'Try another refinement' : 'Refine'),
      el('span', { class: 'hint' }, 'Click a suggestion to use it.')));
  if (keepFocus) return; // don't rebuild while typing
  if (p.compare) {
    const kept = p.versions.find(v => v.id === p.compare.keptId);
    const cand = p.versions.find(v => v.id === p.compare.candidateId);
    box.replaceChildren(el('div', { class: 'compare' },
      versionCard(kept, { choose: `Keep v${kept.n}` }), versionCard(cand, { choose: `Keep v${cand.n}` })), refine);
  } else {
    const cur = currentVersion();
    box.replaceChildren(cur ? versionCard(cur) : el('div', { class: 'empty' }, 'No design yet.'), refine);
  }
  $('#refine-request').value = p.refineRequest || '';
  $('#refine-request').addEventListener('change', e => api('PATCH', '/api/project', { refineRequest: e.target.value }).then(d => { S.project = d.project; }));
}

// P2 [model modify]~ -> [model evaluate] -> [model generate]~
async function doRefine() {
  const text = $('#refine-request').value.trim();
  if (!text) return status('Describe the refinement first.', 'error');
  await act(async () => { S.project = (await api('PATCH', '/api/project', { refineRequest: text })).project; });
  view = 'design';
  await runJob('/api/refine', $('#job'));
}

// P2 [human select] (closes the loop)
function selectVersion(id) {
  act(async () => { await api('POST', '/api/select', { versionId: id }); view = 'design'; await refresh(); });
}

// ---- Edit tab wiring
$('#brief').addEventListener('change', e => act(async () => { S.project = (await api('PATCH', '/api/project', { brief: e.target.value })).project; render(); }));
$('#edit-request').addEventListener('input', e => { S.project.editRequest = e.target.value; render(); });
$('#edit-request').addEventListener('change', e => act(async () => { S.project = (await api('PATCH', '/api/project', { editRequest: e.target.value })).project; render(); }));
$('#source-file').addEventListener('change', e => act(async () => {
  const f = e.target.files[0]; if (!f) return;
  await api('POST', '/api/source', await readImageFile(f));
  e.target.value = '';
  view = 'source';
  await refresh();
}));
$('#from-current').addEventListener('click', () => act(async () => { await api('POST', '/api/source/from-current'); view = 'source'; await refresh(); }));
$('#extract').addEventListener('click', async () => {
  await act(async () => { S.project = (await api('PATCH', '/api/project', { brief: $('#brief').value })).project; });
  view = 'source';
  await runJob('/api/extract', $('#job'));
});
$('#modify').addEventListener('click', async () => {
  await act(async () => { S.project = (await api('PATCH', '/api/project', { editRequest: $('#edit-request').value })).project; });
  if (await runJob('/api/modify', $('#job'))) view = 'design';
  render();
});
document.querySelectorAll('#view-toggle button').forEach(b => b.addEventListener('click', () => { view = b.dataset.view; render(); }));

// ------------------------------------------------------------------ Spec & pick tab (P3, P4)
let specOptionsFilled = false;
function renderSpec() {
  const p = S.project;
  const cur = currentVersion();
  $('#spec-design').replaceChildren(cur ? svgImg(cur.svg, 'current design') : el('div', { class: 'empty' }, 'Finish an edit first.'));
  const form = $('#spec-form');
  if (!specOptionsFilled) {
    form.purpose.replaceChildren(el('option', { value: '' }, '—'), ...S.purposes.map(x => el('option', {}, x)));
    form.format.replaceChildren(el('option', { value: '' }, '—'), ...S.formats.map(x => el('option', {}, x)));
    specOptionsFilled = true;
    if (p.spec) {
      for (const k of ['title', 'purpose', 'format', 'audience', 'notes']) form[k].value = p.spec[k] || '';
      form.keyAttributes.value = (p.spec.keyAttributes || []).join(', ');
    } else if (p.ratings.length) {
      form.keyAttributes.value = p.ratings.filter(r => r.importance >= 4).map(r => r.value).join(', ');
    }
  }
  [...form.elements].forEach(x => { x.disabled = !cur; });

  // r12* library with r13* labels
  const labels = new Map(p.fitLabels.map(l => [l.id, l]));
  const filter = $('#fit-filter').value;
  const order = { 'strong fit': 0, 'partial fit': 1, 'poor fit': 2 };
  const items = S.library
    .filter(i => !filter || labels.get(i.id)?.label === filter)
    .sort((a, b) => (order[labels.get(a.id)?.label] ?? 3) - (order[labels.get(b.id)?.label] ?? 3));
  $('#library').replaceChildren(...items.map(item => {
    const l = labels.get(item.id);
    return el('div', { class: 'card' + (selectedLibraryId === item.id ? ' selected' : ''), onclick: () => { selectedLibraryId = item.id; render(); } },
      el('div', { class: 'canvas' }, svgImg(item.svg, item.name)),
      el('div', { class: 'card-meta' },
        el('b', {}, item.name), ' ', el('span', { class: 'muted small' }, item.origin),
        l ? el('div', {}, el('span', { class: 'label l-' + (l.label || 'none').replace(' ', '-') }, l.label || 'not labelled'), el('div', { class: 'small muted' }, l.reason)) : null,
        el('button', { class: 'ghost small del', title: 'Remove from library', onclick: e => { e.stopPropagation(); removeLibrary(item.id); } }, '×')));
  }));
  $('#assign').disabled = jobRunning || !p.spec;
  $('#assign').title = p.spec ? '' : 'Save a spec first';
  $('#pick-final').disabled = !selectedLibraryId || !S.library.some(i => i.id === selectedLibraryId);
}

function removeLibrary(id) {
  act(async () => { if (!confirm('Remove this image from the library?')) return; await api('DELETE', '/api/library/' + id); await refresh(); });
}

// P3 [human specify]: r7 -> r11
$('#spec-form').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  act(async () => {
    S.project = (await api('POST', '/api/spec', {
      title: f.title.value, purpose: f.purpose.value, format: f.format.value, audience: f.audience.value,
      keyAttributes: f.keyAttributes.value, notes: f.notes.value,
    })).project;
    status('Spec saved.');
    render();
  });
});
$('#fit-filter').addEventListener('change', render);
$('#assign').addEventListener('click', () => runJob('/api/assign', $('#job-assign')));
$('#library-file').addEventListener('change', e => act(async () => {
  const f = e.target.files[0]; if (!f) return;
  await api('POST', '/api/library', await readImageFile(f));
  e.target.value = '';
  await refresh();
}));
// P4 [human select]: r12* -> r14_1
$('#pick-final').addEventListener('click', () => act(async () => {
  const p = S.project;
  if (p.final && p.final.versions.length > 1 && !confirm('Replace the current final design and its edits?')) return;
  await api('POST', '/api/final', { libraryId: selectedLibraryId });
  await refresh();
  document.querySelector('#tabs button[data-tab=review]').click();
}));

// ------------------------------------------------------------------ Review tab (P5, P6, P7)
const editor = new SvgEditor($('#final-canvas'), { onChange: syncEditorTools });
let loadedFinalKey = null;

function renderReview() {
  const f = S.project.final;
  $('#final-title').textContent = f ? `Final design: ${f.name} (r14_${f.versions.length})` : 'No final design picked yet — pick one in “Spec & pick”.';
  $('#editor-tools').hidden = !f;
  const key = f ? f.libraryId + ':' + f.versions.length : null;
  if (key !== loadedFinalKey) {
    loadedFinalKey = key;
    if (f) editor.load(f.versions[f.versions.length - 1]);
    else $('#final-canvas').replaceChildren();
  }
  document.querySelectorAll('#verdict button').forEach(b => { b.classList.toggle('active', f?.verdict === b.dataset.v); b.disabled = !f; });
  setField($('#comments'), f?.comments || '');
  $('#comments').disabled = $('#save-comments').disabled = !f;
  $('#ed-undo').disabled = !f || f.versions.length < 2;
  if (f) $('#ed-download').href = svgUrl(f.versions[f.versions.length - 1]);
  $('#final-versions').replaceChildren(...(f ? f.versions.map((svg, i) => el('li', {}, svgImg(svg, 'r14_' + (i + 1)), el('span', {}, `r14_${i + 1}`, i === 0 ? ' (picked)' : ' (manual edit)'))) : []));
}

function syncEditorTools() {
  const has = !!editor.selected;
  const fill = editor.fill();
  $('#ed-fill').disabled = !has;
  if (/^#[0-9a-f]{6}$/i.test(fill)) $('#ed-fill').value = fill;
  const t = editor.text();
  $('#ed-text').disabled = t == null;
  if (document.activeElement !== $('#ed-text')) $('#ed-text').value = t ?? '';
  $('#ed-delete').disabled = !has;
  $('#ed-save').disabled = !editor.dirty;
}

// P5 [human evaluate]: r14 -> r15
document.querySelectorAll('#verdict button').forEach(b => b.addEventListener('click', () => act(async () => {
  const v = S.project.final?.verdict === b.dataset.v ? null : b.dataset.v;
  S.project = (await api('POST', '/api/final/review', { verdict: v })).project; render();
})));
// P6 [human evaluate]: r14 -> r16
$('#save-comments').addEventListener('click', () => act(async () => {
  S.project = (await api('POST', '/api/final/review', { comments: $('#comments').value })).project;
  status('Comments saved.'); render();
}));
// P7 [human modify]: r14_n -> r14_n+1
$('#ed-fill').addEventListener('input', e => editor.setFill(e.target.value));
$('#ed-text').addEventListener('input', e => editor.setText(e.target.value));
$('#ed-delete').addEventListener('click', () => editor.remove());
$('#ed-save').addEventListener('click', () => act(async () => {
  const svg = editor.serialize();
  S.project = (await api('POST', '/api/final/edit', { svg })).project;
  status('Edit saved as a new version.');
  render();
}));
$('#ed-undo').addEventListener('click', () => act(async () => { S.project = (await api('POST', '/api/final/undo')).project; render(); }));
window.addEventListener('keydown', e => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && $('#tab-review').classList.contains('active') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) editor.remove();
});

refresh().catch(e => status(e.message, 'error'));
