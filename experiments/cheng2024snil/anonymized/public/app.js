// Front-end for Report Studio. Names follow the design identifiers (r1 … r38).
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = { sessionId: null, dataset: null, view: null, trace: null, selectedSection: null, busy: false, reasons: {} };

const EXAMPLES = {
  'coffee-sales': ['How did online sales develop compared to store sales, and which products drive the growth?', 'Which region earns the most revenue, and is Cold Brew really a summer drink?', 'Give management a short overview of 2025 performance by product.'],
  'city-air': ['Which cities have the worst air, and how does pollution change with the seasons?', 'Is there a relation between temperature and PM2.5 across cities?', 'Write a short public-health briefing about NO2 in Milan and Paris.'],
  'bike-share': ['Which stations are busiest, and how do weekends differ from weekdays?', 'How does ridership change over the year, and what happens at University station in summer?', 'Are members taking longer or shorter rides than casual users on weekends?'],
};

const P2_STEPS = [
  ['model_1-extract', '[model_1 extract] understand the question → intent r7'],
  ['tool_2-decompose', '[tool_2 decompose] split into analysis tasks r8*'],
  ['model_2-assign', '[model_2 assign] choose genre r9 and tone r10'],
  ['tool_4-extract', '[tool_4 extract] working data r11 + relevant columns r12'],
  ['tool_3-extract', '[tool_3 extract] read illustration metadata r13*'],
  ['tool_4-match', '[tool_4 match] pick illustrations r14*'],
  ['tool_4-select', '[tool_4 select] layout template r15'],
  ['tool_4-compose', '[tool_4 compose] section plan r16* + summary tables r17*'],
  ['model_3-generate-sections', '[model_3 generate] write sections r18* + chart descriptions r19*'],
  ['tool_5-extract', '[tool_5 extract] chart specs r20*'],
  ['tool_5-execute', '[tool_5 execute] chart data r21*'],
  ['tool_5-translate', '[tool_5 translate] render charts r22*'],
  ['model_3-generate-captions', '[model_3 generate] captions r23*'],
  ['tool_5-compose', '[tool_5 compose] assemble report r24 + layout r25*'],
];
const P5_STEPS = [
  ['tool_5-extract', '[tool_5 extract] read your text → chart spec r30*'],
  ['tool_5-execute', '[tool_5 execute] chart data r31*'],
  ['tool_5-translate', '[tool_5 translate] charts r32*'],
  ['model_3-generate-captions', '[model_3 generate] new captions r33*'],
];

// ------------------------------------------------------------------ API helpers
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}
async function stream(path, body, onEvent) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
}

function showError(msg) {
  const e = $('#error');
  e.textContent = msg;
  e.classList.toggle('hidden', !msg);
}

function showProgress(title, steps) {
  const p = $('#progress');
  p.innerHTML = `<b>${esc(title)}</b><ol>${steps.map(([id, label]) => `<li data-step="${id}">${esc(label)}</li>`).join('')}</ol>`;
  p.classList.remove('hidden');
}
function markStep(id, status) {
  const li = $(`#progress li[data-step="${id}"]`);
  if (li) li.className = status;
}

// ------------------------------------------------------------------ tabs
for (const nav of $$('nav.tabs')) {
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) openTab(nav.dataset.tabs, b.dataset.tab);
  });
}
function openTab(group, tab) {
  $$(`nav.tabs[data-tabs="${group}"] button`).forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  $$(`.tabpanes[data-tabs="${group}"] > div`).forEach((x) => x.classList.toggle('active', x.dataset.pane === tab));
  if (tab === 'overview') refreshOverview();
}

// ------------------------------------------------------------------ Process 1: r1 -> [tool_1 execute] -> r2 + r3 + r4 + r5*
async function loadDatasets() {
  const { datasets } = await api('/api/datasets');
  $('#r1').innerHTML = datasets.map((d) => `<option value="${esc(d.id)}">${esc(d.title)}</option>`).join('');
  $('#r1').addEventListener('change', (e) => loadDataset(e.target.value));
  await loadDataset(datasets[0].id);
}

async function loadDataset(r1) {
  showError('');
  const d = await api('/api/load', { r1, sessionId: state.sessionId });
  state.sessionId = d.sessionId;
  state.dataset = d;
  state.view = null;
  state.trace = null;
  state.selectedSection = null;
  $('#r4').innerHTML = `<h3>${esc(d.r4.title)}</h3><p>${esc(d.r4.description)}</p><p class="small muted">${d.r4.rowCount} rows · ${d.r4.columnCount} columns · ${esc(d.r4.source)}</p>`;
  $('#r3').innerHTML = `<table class="data"><thead><tr><th>column</th><th>type</th><th>distinct</th><th>range / top values</th></tr></thead><tbody>${d.r3.rows.map((p) => `<tr title="${esc(p.description)}"><td><b>${esc(p.column)}</b></td><td><span class="type ${p.type}">${p.type}</span></td><td class="num">${p.distinct}</td><td>${p.type === 'numeric' ? `${p.min} – ${p.max} (mean ${p.mean})` : p.type === 'temporal' ? `${esc(p.min)} → ${esc(p.max)}` : esc(p.top.slice(0, 4).map((t) => t.value).join(', '))}</td></tr>`).join('')}</tbody></table>`;
  const cols = d.r2.columns;
  $('#r2').innerHTML = `<p class="small muted">Showing ${Math.min(200, d.r2.rows.length)} of ${d.r2.rowCount} rows</p><table class="data"><thead><tr>${cols.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>${d.r2.rows.slice(0, 200).map((r) => `<tr>${cols.map((c) => `<td class="${c.type === 'numeric' ? 'num' : ''}">${esc(r[c.name])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  $('#r5').innerHTML = d.r5.map((img) => `<figure>${img.svg}<figcaption>${esc((img.svg.match(/<title>(.*?)<\/title>/) || [])[1] || img.id)}</figcaption></figure>`).join('') || '<p class="muted">No illustrations.</p>';
  $('#examples').innerHTML = (EXAMPLES[r1] || []).map((q) => `<button type="button">${esc(q)}</button>`).join('');
  $$('#examples button').forEach((b) => b.addEventListener('click', () => { $('#r6').value = b.textContent; }));
  $('#report').innerHTML = `<div class="empty"><h2>${esc(d.r4.title)}</h2><p>Ask a question on the left to generate a report about this dataset.</p></div>`;
  $('#trace').innerHTML = '<p class="muted">Steps of the generation run appear here.</p>';
  $('#r25').innerHTML = '';
  $('#r20').innerHTML = '';
  $('#r26').innerHTML = '';
  $('#r28').innerHTML = '';
  $('#history').innerHTML = '<option>—</option>';
  $('#history').disabled = true;
  $('#applyLayout').disabled = true;
}

// ------------------------------------------------------------------ Process 2: r6 [human specify] -> ... -> r24
$('#generate').addEventListener('click', generate);
async function generate() {
  const r6 = $('#r6').value.trim();
  if (!r6) { showError('Write a question first.'); $('#r6').focus(); return; }
  if (state.busy) return;
  state.busy = true;
  showError('');
  $('#generate').disabled = true;
  $('#generate').textContent = 'Generating…';
  showProgress('Generating report', P2_STEPS);
  openTab('right', 'pipeline');
  const traceSteps = [];
  $('#trace').innerHTML = '';
  try {
    await stream('/api/generate', { sessionId: state.sessionId, r6 }, (ev) => {
      if (ev.type === 'step') {
        markStep(ev.step, ev.status);
        if (ev.status === 'done') { traceSteps.push(ev); renderTraceStep(ev); }
      } else if (ev.type === 'trace') {
        state.trace = ev.trace;
        renderLabels(ev.trace);
      } else if (ev.type === 'result') {
        state.reasons = {};
        state.selectedSection = ev.view.sections[0]?.id || null;
        renderView(ev.view);
      } else if (ev.type === 'error') {
        showError(`Generation failed: ${ev.message}`);
      }
    });
  } catch (e) { showError(e.message); }
  state.busy = false;
  $('#generate').disabled = false;
  $('#generate').textContent = state.view ? 'Regenerate report' : 'Generate report';
  setTimeout(() => $('#progress').classList.add('hidden'), 800);
}

function renderTraceStep(ev) {
  const d = document.createElement('details');
  d.innerHTML = `<summary>${esc(ev.label)} <span class="ms">${ev.ms} ms</span></summary><pre>${esc(JSON.stringify(ev.output, null, 2))}</pre>`;
  $('#trace').appendChild(d);
}
function renderLabels(t) {
  const div = document.createElement('div');
  div.innerHTML = `<div class="labels"><span class="chip">genre r9: ${esc(t.r9)}</span><span class="chip">tone r10: ${esc(t.r10)}</span></div><p class="small muted">${esc(t.labelRationale || '')}</p>`;
  $('#trace').prepend(div);
}

// ------------------------------------------------------------------ rendering the current report version
function renderView(view) {
  state.view = view;
  if (!view.report) return;
  $('#report').innerHTML = view.report.html;
  // P5 affordance: edit narrative in place
  for (const sec of $$('#report .r-text')) {
    const id = sec.dataset.section;
    const btn = document.createElement('button');
    btn.className = 'ghost edit-btn';
    btn.textContent = 'Edit text';
    btn.addEventListener('click', () => startNarrativeEdit(id));
    sec.appendChild(btn);
    if (state.reasons[id]) {
      const r = document.createElement('div');
      r.className = 'reasons';
      r.innerHTML = `<b>Chart updated from your text:</b> ${esc(state.reasons[id].join('; '))}`;
      sec.appendChild(r);
    }
  }
  for (const fig of $$('#report .r-chart')) {
    const s = view.sections.find((x) => x.id === fig.dataset.section);
    if (s?.captionStale) fig.insertAdjacentHTML('beforeend', '<div class="stale">Chart was edited; caption is from the earlier chart.</div>');
    fig.classList.toggle('selected-chart', fig.dataset.section === state.selectedSection);
    fig.addEventListener('click', () => { state.selectedSection = fig.dataset.section; renderChartForm(); openTab('right', 'chart'); $$('#report .r-chart').forEach((f) => f.classList.toggle('selected-chart', f === fig)); });
  }
  renderHistory();
  renderLayout();
  renderChartForm();
  if ($('nav.tabs[data-tabs="right"] button.active').dataset.tab === 'overview') refreshOverview();
}

function renderHistory() {
  const h = $('#history');
  h.disabled = false;
  h.innerHTML = state.view.history.map((v) => `<option value="${v.index}" ${v.active ? 'selected' : ''}>${esc(v.id)} — ${esc(v.label)}</option>`).join('');
}
$('#history').addEventListener('change', async (e) => {
  try { renderView(await api('/api/revert', { sessionId: state.sessionId, index: Number(e.target.value) })); } catch (err) { showError(err.message); }
});

// ------------------------------------------------------------------ Process 3: r24 + r3 -> translate r26 -> [human select] r27 -> extract r28
async function refreshOverview() {
  if (!state.sessionId) return;
  const { r26 } = await api('/api/overview', { sessionId: state.sessionId });
  $('#r26').innerHTML = r26;
  for (const g of $$('#r26 .ov-card')) g.addEventListener('click', () => selectColumn(g.dataset.column));
}
async function selectColumn(r27) {
  $$('#r26 .ov-card').forEach((g) => g.classList.toggle('sel', g.dataset.column === r27));
  const { r28 } = await api('/api/column', { sessionId: state.sessionId, r27 });
  const stats = r28.type === 'numeric' ? `<dt>range</dt><dd>${r28.min} – ${r28.max}</dd><dt>mean</dt><dd>${r28.mean}</dd>` : `<dt>values</dt><dd>${esc((r28.top || []).map((t) => `${t.value} (${t.n})`).join(', '))}</dd>`;
  $('#r28').innerHTML = `<h4>${esc(r28.column)} <span class="type ${r28.type}">${r28.type}</span></h4><p>${esc(r28.description)}</p><dl><dt>distinct</dt><dd>${r28.distinct}</dd><dt>missing</dt><dd>${r28.missing}</dd>${stats}</dl><b>In the report</b>${r28.usedIn.length ? `<ul>${r28.usedIn.map((u) => `<li><a href="#" data-sec="${esc(u.sectionId)}">${esc(u.heading)}</a>: ${[...u.chartRoles.map((r) => `chart ${r}`), u.mentionedInText ? 'mentioned in text' : ''].filter(Boolean).join(', ')}</li>`).join('')}</ul>` : '<p class="muted">Not used in the current report.</p>'}`;
  $$('#r28 a[data-sec]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $(`#report .r-text[data-section="${a.dataset.sec}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
}

// ------------------------------------------------------------------ Process 4: r25 [human modify] -> r25_2 -> compose r29
let layoutDraft = [];
function renderLayout() {
  layoutDraft = state.view.layout.map((b) => ({ ...b })).sort((a, b) => a.order - b.order);
  drawLayout();
  $('#applyLayout').disabled = false;
}
function blockName(b) {
  const s = state.view.sections.find((x) => x.id === b.sectionId);
  if (b.kind === 'header') return 'Title & lede';
  if (b.kind === 'image') return b.blockId.replace(/^image-/, 'illustration: ');
  return `${s?.heading || b.sectionId}`;
}
function drawLayout() {
  const ol = $('#r25');
  ol.innerHTML = layoutDraft.map((b, i) => `<li draggable="true" data-i="${i}" class="${b.visible ? '' : 'off'}"><span class="kind ${b.kind}">${b.kind}</span><span class="name">${esc(blockName(b))}</span><button data-act="width" title="toggle width">${b.width === 'full' ? 'full' : '½'}</button><button data-act="vis" title="show/hide">${b.visible ? 'hide' : 'show'}</button></li>`).join('');
  let from = null;
  for (const li of $$('li', ol)) {
    li.addEventListener('dragstart', () => { from = Number(li.dataset.i); li.classList.add('dragging'); });
    li.addEventListener('dragend', () => li.classList.remove('dragging'));
    li.addEventListener('dragover', (e) => e.preventDefault());
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      const to = Number(li.dataset.i);
      if (from === null || from === to) return;
      const [m] = layoutDraft.splice(from, 1);
      layoutDraft.splice(to, 0, m);
      drawLayout();
    });
    li.addEventListener('click', (e) => {
      const act = e.target.dataset.act;
      const b = layoutDraft[Number(li.dataset.i)];
      if (act === 'width') b.width = b.width === 'full' ? 'half' : 'full';
      if (act === 'vis') b.visible = !b.visible;
      if (act) drawLayout();
    });
  }
}
$('#applyLayout').addEventListener('click', async () => {
  const r25_2 = layoutDraft.map((b, order) => ({ blockId: b.blockId, order, width: b.width, visible: b.visible }));
  try { renderView(await api('/api/layout', { sessionId: state.sessionId, r25: r25_2 })); } catch (e) { showError(e.message); }
});

// ------------------------------------------------------------------ Process 5: r18 [human modify] -> r18_2 -> ... -> r34
function startNarrativeEdit(sectionId) {
  const box = $(`#report .r-narrative[data-section="${sectionId}"]`);
  if (!box || box.isContentEditable) return;
  const original = box.innerHTML;
  box.contentEditable = 'true';
  box.focus();
  const bar = document.createElement('div');
  bar.className = 'edit-bar';
  bar.innerHTML = '<button class="primary">Apply &amp; update chart</button><button class="ghost">Cancel</button>';
  box.after(bar);
  const [apply, cancel] = $$('button', bar);
  cancel.addEventListener('click', () => { box.contentEditable = 'false'; box.innerHTML = original; bar.remove(); });
  apply.addEventListener('click', async () => {
    const narrative = [...box.querySelectorAll('p')].map((p) => p.innerText.trim()).filter(Boolean).join('\n\n') || box.innerText.trim();
    apply.disabled = true;
    apply.textContent = 'Updating…';
    showProgress('Updating section from your text', P5_STEPS);
    showError('');
    try {
      await stream('/api/narrative', { sessionId: state.sessionId, edits: [{ sectionId, narrative }] }, (ev) => {
        if (ev.type === 'step') markStep(ev.step, ev.status);
        if (ev.type === 'result') {
          for (const s of ev.r30) state.reasons[s.sectionId] = [...s.reasons, ...(s.warnings || [])];
          state.selectedSection = sectionId;
          renderView(ev.view);
        }
        if (ev.type === 'error') { showError(`Update failed: ${ev.message}`); apply.disabled = false; apply.textContent = 'Apply & update chart'; }
      });
    } catch (e) { showError(e.message); }
    setTimeout(() => $('#progress').classList.add('hidden'), 800);
  });
}

// ------------------------------------------------------------------ Process 6: r20 [human modify] -> r20_2 + r35 -> ... -> r38
function renderChartForm() {
  const v = state.view;
  if (!v?.sections?.length) return;
  const sec = v.sections.find((s) => s.id === state.selectedSection) || v.sections[0];
  state.selectedSection = sec.id;
  const sp = sec.spec;
  const fields = v.fields;
  const opt = (list, cur, none) => `${none ? `<option value="">${none}</option>` : ''}${list.map((f) => `<option value="${esc(f.name ?? f)}" ${(f.name ?? f) === cur ? 'selected' : ''}>${esc(f.name ?? f)}${f.type ? ` (${f.type})` : ''}</option>`).join('')}`;
  const xVals = fields.find((f) => f.name === sp.x)?.values || [];
  const filterField = sp.filter?.field || '';
  const filterVals = fields.find((f) => f.name === filterField)?.values || [];
  $('#r20').innerHTML = `
    <label>Section</label><select name="section">${v.sections.map((s) => `<option value="${s.id}" ${s.id === sec.id ? 'selected' : ''}>${esc(s.heading)}</option>`).join('')}</select>
    <div class="spec-text">${esc(sec.specText)}</div>
    <label>Mark</label><div class="marks">${v.marks.map((m) => `<button type="button" data-mark="${m}" class="${m === sp.mark ? 'on' : ''}">${m}</button>`).join('')}</div>
    <div class="row"><div><label>x</label><select name="x">${opt(fields, sp.x)}</select></div><div><label>y</label><select name="y">${opt(fields.filter((f) => f.type === 'numeric'), sp.y, '(none — count)')}</select></div></div>
    <div class="row"><div><label>aggregate</label><select name="agg">${opt(v.aggs, sp.agg)}</select></div><div><label>color by</label><select name="color">${opt(fields.filter((f) => f.type !== 'numeric'), sp.color, '(none)')}</select></div></div>
    <div class="row"><div><label>sort</label><select name="sort">${opt(['none', 'desc', 'asc'], sp.sort)}</select></div><div><label>top n</label><input name="limit" type="number" min="1" value="${sp.limit ?? ''}" placeholder="all"></div></div>
    <label>filter field</label><select name="filterField">${opt(fields.filter((f) => f.type !== 'numeric'), filterField, '(no filter)')}</select>
    ${filterField ? `<div class="vals" data-group="filter">${filterVals.map((x) => `<label><input type="checkbox" value="${esc(x)}" ${sp.filter.values.includes(x) ? 'checked' : ''}>${esc(x)}</label>`).join('')}</div>` : ''}
    ${xVals.length ? `<label>highlight ${esc(sp.x)} values</label><div class="vals" data-group="highlight">${xVals.map((x) => `<label><input type="checkbox" value="${esc(x)}" ${sp.highlight.includes(x) ? 'checked' : ''}>${esc(x)}</label>`).join('')}</div>` : ''}
    <div class="actions"><button type="submit" class="primary">Apply chart edit</button></div>`;
  const form = $('#r20');
  form.section.addEventListener('change', (e) => { state.selectedSection = e.target.value; renderChartForm(); $$('#report .r-chart').forEach((f) => f.classList.toggle('selected-chart', f.dataset.section === state.selectedSection)); });
  $$('.marks button', form).forEach((b) => b.addEventListener('click', () => { $$('.marks button', form).forEach((x) => x.classList.toggle('on', x === b)); }));
  form.filterField.addEventListener('change', (e) => {
    // show values of the newly chosen filter field without applying yet
    const vals = fields.find((f) => f.name === e.target.value)?.values || [];
    $('.vals[data-group="filter"]', form)?.remove();
    if (vals.length) e.target.insertAdjacentHTML('afterend', `<div class="vals" data-group="filter">${vals.map((x) => `<label><input type="checkbox" value="${esc(x)}">${esc(x)}</label>`).join('')}</div>`);
  });
}
$('#r20').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const sp = state.view.sections.find((s) => s.id === state.selectedSection).spec;
  const checked = (g) => $$(`.vals[data-group="${g}"] input:checked`, form).map((i) => i.value);
  const filterField = form.filterField.value;
  const next = {
    mark: $('.marks button.on', form)?.dataset.mark || sp.mark,
    x: form.x.value,
    y: form.y.value || null,
    agg: form.y.value ? form.agg.value : 'count',
    color: form.color.value || null,
    sort: form.sort.value,
    limit: form.limit.value ? Number(form.limit.value) : null,
    filter: filterField && checked('filter').length ? { field: filterField, values: checked('filter') } : null,
    highlight: form.x.value === sp.x ? checked('highlight') : [],
  };
  // r35: only the fields the human changed
  const changes = Object.fromEntries(Object.entries(next).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(sp[k] ?? null)));
  if (!Object.keys(changes).length) { $('#r35').textContent = 'Nothing changed.'; return; }
  try {
    const view = await api('/api/chart', { sessionId: state.sessionId, sectionId: state.selectedSection, changes });
    $('#r35').textContent = `Edit command r35: ${JSON.stringify(view.r35.changes)}${view.r35.warnings?.length ? ` — ${view.r35.warnings.join('; ')}` : ''}`;
    renderView(view);
  } catch (err) { showError(err.message); }
});

loadDatasets().catch((e) => showError(e.message));
