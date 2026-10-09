import { parseRules, formatRules, formatCond } from '/lib/rules.js';

// ------------------------------------------------------------------ state & helpers
let S = null; // server project state (all design representations)
const ui = {
  tab: localStorage.getItem('tab') || 'setup',
  selection: new Set(), // seed_images_1 / images_to_label_1
  filter: 'all',
  focus: null, // image shown in detail panel
  draftText: null, // rules_3 being edited
  preview: null, // result of [tool assign]+[tool evaluate] on the draft
  draftError: null,
  activeRound: null,
  configDraft: null,
  busy: false,
};
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const PALETTE = ['#d6336c', '#2b8a3e', '#1c7ed6', '#e67700', '#7048e8', '#0c8599', '#5c940d', '#862e9c', '#c92a2a'];
const colorOf = (c) => PALETTE[Math.max(0, S.classes.indexOf(c)) % PALETTE.length];
const chip = (c, auto = false, extra = '') => c === null || c === undefined
  ? `<span class="chip none">none${extra}</span>`
  : `<span class="chip ${auto ? 'auto' : ''}" style="${auto ? `color:${colorOf(c)};border-color:${colorOf(c)}` : `background:${colorOf(c)}`}">${esc(c)}${extra}</span>`;

function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = error ? 'error' : ''; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), error ? 6000 : 2500);
}

async function api(method, url, body, isForm = false) {
  const res = await fetch(url, {
    method,
    headers: isForm || !body ? {} : { 'Content-Type': 'application/json' },
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
async function act(fn, okMsg) {
  try {
    ui.busy = true; render();
    const r = await fn();
    if (r && r.classes) S = r;
    if (okMsg) toast(okMsg);
  } catch (e) { toast(e.message, true); }
  finally { ui.busy = false; render(); }
}

let pollTimer = null;
function poll() {
  clearTimeout(pollTimer);
  if (S?.extraction.status !== 'running') return;
  pollTimer = setTimeout(async () => {
    S = await api('GET', '/api/state');
    if (S.extraction.status !== 'running') toast('Extraction finished');
    render(); poll();
  }, 1500);
}

// ------------------------------------------------------------------ layout
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  const nFeat = S.images.filter((i) => S.features[i.id]).length;
  $('#status').innerHTML = `${S.images.length} pool · ${S.holdoutImages.length} holdout · ${nFeat} with features · ${Object.keys(S.manualLabels).length} labeled · round ${S.rounds.length}`
    + (S.extraction.status === 'running' ? ` · <span class="spinner"></span> extracting ${S.extraction.done}/${S.extraction.total}` : '')
    + (ui.busy ? ' · <span class="spinner"></span>' : '');
  const view = $('#view');
  const scroll = window.scrollY;
  const active = document.activeElement?.id === 'dsl' ? { s: document.activeElement.selectionStart, e: document.activeElement.selectionEnd } : null;
  ({ setup: renderSetup, label: renderLabel, rules: renderRules, history: renderHistory })[ui.tab](view);
  if (active && $('#dsl')) { $('#dsl').focus(); $('#dsl').setSelectionRange(active.s, active.e); }
  window.scrollTo(0, scroll);
}

document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
  ui.tab = b.dataset.tab; localStorage.setItem('tab', ui.tab);
  if (ui.tab === 'rules' && S.rules.length) act(() => api('POST', '/api/importance')); // process 4 starts with [tool evaluate]
  render();
}));

// ------------------------------------------------------------------ process 1: setup + [human specify] + [model extract]
function renderSetup(view) {
  if (!ui.configDraft) ui.configDraft = structuredClone({ predicateConfig: S.predicateConfig, extractorConfig: S.extractorConfig });
  const d = ui.configDraft;
  const ex = S.extraction;
  const preds = S.predicateConfig.predicates;
  const all = [...S.images.map((i) => ({ ...i, set: 'pool' })), ...S.holdoutImages.map((i) => ({ ...i, set: 'holdout' }))];

  view.innerHTML = `
  <section>
    <h2>Dataset</h2>
    <div class="row">
      <button id="sample">Load sample shapes dataset</button>
      <button id="reset" class="danger">Reset project</button>
      <span class="hint">or bring your own images below.</span>
    </div>
    <h3>Classes</h3>
    <div class="row"><input id="classes" size="40" value="${esc(S.classes.join(', '))}" placeholder="e.g. cat, dog" /><button id="saveClasses">Save classes</button>
      ${S.classes.map((c) => chip(c)).join(' ')}</div>
    <div class="cols even" style="margin-top:10px">
      <div>
        <h3>Unlabeled pool (images) — ${S.images.length}</h3>
        <input type="file" id="poolFiles" multiple accept="image/*" />
      </div>
      <div>
        <h3>Labeled holdout (holdout images + labels) — ${S.holdoutImages.length}</h3>
        <div class="row"><select id="holdoutClass">${S.classes.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <input type="file" id="holdoutFiles" multiple accept="image/*" ${S.classes.length ? '' : 'disabled'} /></div>
        <div class="hint">Pick the class, then upload images of that class.</div>
        <div class="row" style="margin-top:6px">${S.classes.map((c) => `${chip(c)} ${Object.values(S.holdoutLabels).filter((l) => l === c).length}`).join(' &nbsp; ')}</div>
      </div>
    </div>
  </section>

  <section>
    <h2>Predicates to extract <span class="hint">(predicate config)</span></h2>
    <p class="hint">Each predicate is a question the vision model answers for every image. The rules are built from these answers.</p>
    <table id="predTable">
      <tr><th>name</th><th>type</th><th>options (category only)</th><th>question for the model</th><th></th></tr>
      ${d.predicateConfig.predicates.map((p, i) => `
        <tr data-i="${i}">
          <td><input data-f="name" value="${esc(p.name)}" size="16" class="code" /></td>
          <td><select data-f="type">${['boolean', 'count', 'category'].map((t) => `<option ${t === p.type ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
          <td><input data-f="options" value="${esc((p.options || []).join(', '))}" size="22" ${p.type === 'category' ? '' : 'disabled'} /></td>
          <td><input data-f="question" value="${esc(p.question)}" style="width:100%" /></td>
          <td><button data-del="${i}" class="danger">✕</button></td>
        </tr>`).join('')}
    </table>
    <div class="row" style="margin-top:8px"><button id="addPred">+ Add predicate</button></div>

    <h2 style="margin-top:16px">Extractor <span class="hint">(extractor config)</span></h2>
    <div class="row">
      <label>Images per model call <input id="batchSize" type="number" min="1" max="10" value="${d.extractorConfig.batchSize}" style="width:60px" /></label>
      <label>Parallel calls <input id="concurrency" type="number" min="1" max="8" value="${d.extractorConfig.concurrency}" style="width:60px" /></label>
      <label>Model <input id="model" value="${esc(d.extractorConfig.model)}" placeholder="CLI default" size="14" /></label>
    </div>
    <div style="margin-top:6px"><label>Extra instructions for the model<textarea id="extra" rows="2">${esc(d.extractorConfig.extraInstructions)}</textarea></label></div>
    <div class="row" style="margin-top:8px">
      <button id="saveConfig">Save configuration</button>
      <button id="extract" class="primary" ${ex.status === 'running' ? 'disabled' : ''}>Extract missing features</button>
      <button id="extractAll" ${ex.status === 'running' ? 'disabled' : ''}>Re-extract all</button>
      ${ex.total ? `<div class="progress"><div style="width:${(100 * ex.done) / ex.total}%"></div></div><span>${ex.done}/${ex.total} · ${ex.status}</span>` : ''}
    </div>
    ${ex.errors.length ? `<div class="errors">${ex.errors.map(esc).join('<br>')}</div>` : ''}
  </section>

  <section>
    <h2>Extracted features <span class="hint">(visual features + holdout features)</span></h2>
    ${preds.length ? `<div style="overflow:auto;max-height:520px"><table>
      <tr><th></th><th>image</th><th>set</th>${preds.map((p) => `<th class="code">${esc(p.name)}</th>`).join('')}</tr>
      ${all.map((im) => {
        const f = S.features[im.id];
        return `<tr><td><img class="thumb" src="/images/${im.file}" loading="lazy"/></td><td class="code">${esc(im.name)}</td>
          <td>${im.set === 'holdout' ? `holdout ${chip(S.holdoutLabels[im.id])}` : 'pool'}</td>
          ${preds.map((p) => !f ? '<td class="hint">–</td>' : f[p.name] === null || f[p.name] === undefined
            ? `<td class="null" title="${esc((S.featureErrors[im.id] || []).join('; '))}">?</td>` : `<td>${esc(f[p.name])}</td>`).join('')}
          <td><button data-delimg="${im.id}" class="danger" title="remove image">✕</button></td></tr>`;
      }).join('')}
    </table></div>` : '<p class="hint">Add predicates to see features.</p>'}
  </section>`;

  const readDraft = () => {
    view.querySelectorAll('#predTable tr[data-i]').forEach((tr) => {
      const p = d.predicateConfig.predicates[tr.dataset.i];
      tr.querySelectorAll('[data-f]').forEach((el) => {
        p[el.dataset.f] = el.dataset.f === 'options' ? el.value.split(',').map((s) => s.trim()).filter(Boolean) : el.value.trim();
      });
    });
    d.extractorConfig = { batchSize: +$('#batchSize').value, concurrency: +$('#concurrency').value, model: $('#model').value, extraInstructions: $('#extra').value };
  };
  view.querySelectorAll('#predTable [data-f]').forEach((el) => el.addEventListener('change', () => { readDraft(); render(); }));
  ['#batchSize', '#concurrency', '#model', '#extra'].forEach((s) => $(s).addEventListener('change', readDraft));
  $('#addPred').onclick = () => { readDraft(); d.predicateConfig.predicates.push({ name: `predicate_${d.predicateConfig.predicates.length + 1}`, type: 'boolean', question: '' }); render(); };
  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { readDraft(); d.predicateConfig.predicates.splice(+b.dataset.del, 1); render(); }));
  const saveConfig = async () => { readDraft(); S = await api('PUT', '/api/config', d); ui.configDraft = null; };
  $('#saveConfig').onclick = () => act(saveConfig, 'Configuration saved');
  $('#extract').onclick = () => act(async () => { await saveConfig(); const r = await api('POST', '/api/extract', { mode: 'missing' }); setTimeout(poll, 0); return r; });
  $('#extractAll').onclick = () => act(async () => { await saveConfig(); const r = await api('POST', '/api/extract', { mode: 'all' }); setTimeout(poll, 0); return r; });

  $('#sample').onclick = () => act(async () => { ui.configDraft = null; ui.selection.clear(); return api('POST', '/api/sample'); }, 'Sample dataset loaded');
  $('#reset').onclick = () => confirm('Delete all images, labels and rules?') && act(async () => { ui.configDraft = null; ui.selection.clear(); return api('POST', '/api/reset'); });
  $('#saveClasses').onclick = () => act(() => api('PUT', '/api/classes', { classes: $('#classes').value.split(',') }), 'Classes saved');
  const uploadTo = (set, input, label) => act(async () => {
    const fd = new FormData();
    for (const f of input.files) fd.append('files', f);
    if (label) fd.append('label', label);
    return api('POST', `/api/upload/${set}`, fd, true);
  }, 'Uploaded');
  $('#poolFiles').onchange = (e) => uploadTo('pool', e.target);
  $('#holdoutFiles').onchange = (e) => uploadTo('holdout', e.target, $('#holdoutClass').value);
  view.querySelectorAll('[data-delimg]').forEach((b) => (b.onclick = () => act(() => api('DELETE', `/api/images/${b.dataset.delimg}`))));
}

// ------------------------------------------------------------------ processes 2 + 3: [human select] [human assign] -> learn round
function renderLabel(view) {
  const recIds = new Map(S.recommended.map((r) => [r.imageId, r]));
  const imgs = S.images.filter((im) => {
    const a = S.autoLabels[im.id];
    switch (ui.filter) {
      case 'unlabeled': return !S.manualLabels[im.id];
      case 'labeled': return !!S.manualLabels[im.id];
      case 'recommended': return recIds.has(im.id);
      case 'uncovered': return !S.manualLabels[im.id] && (!a || a.label === null);
      default: return ui.filter.startsWith('auto:') ? a?.label === ui.filter.slice(5) : true;
    }
  });
  const ov = S.ruleAccuracy?.overall;
  const nLabeled = Object.keys(S.manualLabels).length;
  const focus = S.images.find((i) => i.id === ui.focus);

  view.innerHTML = `
  <div class="cols">
    <div>
      <section>
        <div class="row">
          <strong>${ui.selection.size} selected</strong>
          ${S.classes.map((c, i) => `<button data-assign="${esc(c)}" style="background:${colorOf(c)};color:#fff;border-color:${colorOf(c)}" ${ui.selection.size ? '' : 'disabled'}>Label ${esc(c)}<span class="kbd">${i + 1}</span></button>`).join('')}
          <button data-assign="" ${ui.selection.size ? '' : 'disabled'}>Clear label<span class="kbd" style="border-color:#999">0</span></button>
          <button id="selRec" ${S.recommended.length ? '' : 'disabled'}>Select recommended</button>
          <button id="selNone">Select none</button>
        </div>
        <div class="row" style="margin-top:8px">
          <span class="hint">Show:</span>
          ${[['all', 'all'], ['unlabeled', 'unlabeled'], ['labeled', 'labeled'], ['recommended', '★ recommended'], ['uncovered', 'no rule'], ...S.classes.map((c) => [`auto:${c}`, `rules say ${c}`])]
            .map(([k, l]) => `<button data-filter="${esc(k)}" class="${ui.filter === k ? 'primary' : ''}">${esc(l)}</button>`).join('')}
        </div>
        <p class="hint">Click an image to select it. Shift- or ⌘-click adds to the selection. Number keys apply a class. Filled chip = your label, outlined chip = label from the rules.</p>
      </section>
      <div class="gallery">
        ${imgs.map((im) => {
          const a = S.autoLabels[im.id];
          const rec = recIds.get(im.id);
          return `<div class="card ${ui.selection.has(im.id) ? 'selected' : ''} ${rec ? 'rec' : ''}" data-id="${im.id}" title="${esc(im.name)}${rec ? '\n★ ' + esc(rec.reasons.join('; ')) : ''}">
            ${rec ? '<span class="star">★</span>' : ''}
            <img src="/images/${im.file}" loading="lazy" draggable="false" />
            <div class="meta">${S.manualLabels[im.id] ? chip(S.manualLabels[im.id]) : ''}
              ${a ? chip(a.label, true, a.rule >= 0 ? ` R${a.rule + 1}` : '') : ''}
              ${S.features[im.id] ? '' : '<span class="hint">no features</span>'}</div>
          </div>`;
        }).join('') || '<p class="hint">No images match.</p>'}
      </div>
    </div>

    <div>
      <div class="panel">
        <h2>Round ${S.rounds.length + 1}</h2>
        <p class="hint">${S.rules.length ? 'Label more images, starting with the ★ recommended ones, then re-learn the rules.' : 'Pick a few seed images, label them, then learn the first rules.'}</p>
        <div class="row">
          <button id="learn" class="primary" ${nLabeled ? '' : 'disabled'}>${S.rules.length ? 'Re-learn rules' : 'Learn rules'} from ${nLabeled} labels</button>
          <label class="hint">max depth <input id="depth" type="number" min="1" max="6" value="${ui.depth || 4}" style="width:48px"/></label>
        </div>
        ${ov ? `<div style="margin-top:12px">
          <div class="metric"><b>${pct(ov.accuracy)}</b><span>holdout accuracy</span></div>
          <div class="metric"><b>${pct(ov.coverage)}</b><span>holdout coverage</span></div>
          <div class="metric"><b>${pct(ov.poolCoverage)}</b><span>pool labeled by rules</span></div>
        </div>` : ''}
      </div>
      ${S.rules.length ? `<div class="panel"><h2>Rules <span class="hint">(${S.rules.filter((r) => r.enabled).length} active)</span></h2>
        <table>${S.rules.map((r, i) => {
          const st = S.ruleAccuracy?.perRule[i];
          return `<tr class="${r.enabled ? '' : 'disabled'}"><td>R${i + 1}</td><td class="code">${esc(r.isDefault ? 'ELSE' : r.conds.map(formatCond).join(' ∧ '))}</td><td>${chip(r.label)}</td>
            <td title="holdout precision (${st?.holdoutCorrect ?? 0}/${st?.holdoutFired ?? 0})">${pct(st?.precision)}</td></tr>`;
        }).join('')}</table>
        <button id="toRules" style="margin-top:8px">Debug rules →</button></div>` : ''}
      ${S.recommended.length ? `<div class="panel"><h2>★ Recommended to label next</h2>
        <table>${S.recommended.map((r) => {
          const im = S.images.find((i) => i.id === r.imageId);
          return im ? `<tr class="clickable" data-focus="${im.id}"><td><img class="thumb" src="/images/${im.file}"/></td><td class="hint">${esc(r.reasons.join('; ') || 'diverse example')}</td><td>${r.score.toFixed(2)}</td></tr>` : '';
        }).join('')}</table></div>` : ''}
      ${focus ? renderFocus(focus) : ''}
    </div>
  </div>`;

  view.querySelectorAll('.card').forEach((c) => c.addEventListener('click', (e) => {
    const id = c.dataset.id;
    if (e.shiftKey || e.metaKey || e.ctrlKey) ui.selection.has(id) ? ui.selection.delete(id) : ui.selection.add(id);
    else { const only = ui.selection.size === 1 && ui.selection.has(id); ui.selection.clear(); if (!only) ui.selection.add(id); }
    ui.focus = id;
    render();
  }));
  view.querySelectorAll('[data-focus]').forEach((tr) => (tr.onclick = () => { ui.focus = tr.dataset.focus; ui.selection = new Set([ui.focus]); render(); }));
  view.querySelectorAll('[data-filter]').forEach((b) => (b.onclick = () => { ui.filter = b.dataset.filter; render(); }));
  view.querySelectorAll('[data-assign]').forEach((b) => (b.onclick = () => assign(b.dataset.assign || null)));
  $('#selRec').onclick = () => { ui.selection = new Set(S.recommended.map((r) => r.imageId)); render(); };
  $('#selNone').onclick = () => { ui.selection.clear(); render(); };
  $('#depth').onchange = (e) => (ui.depth = +e.target.value);
  $('#learn').onclick = () => act(async () => { const r = await api('POST', '/api/learn', { maxDepth: ui.depth || 4 }); ui.selection.clear(); return r; }, 'Rules learned, applied and evaluated');
  const toRules = $('#toRules');
  if (toRules) toRules.onclick = () => document.querySelector('[data-tab=rules]').click();
}

function renderFocus(im) {
  const f = S.features[im.id];
  const a = S.autoLabels[im.id];
  return `<div class="panel"><h2>${esc(im.name)}</h2>
    <img src="/images/${im.file}" style="width:120px;border-radius:6px"/>
    <p>Your label: ${S.manualLabels[im.id] ? chip(S.manualLabels[im.id]) : '<span class="hint">none</span>'} · Rules: ${a ? chip(a.label, true, a.rule >= 0 ? ` R${a.rule + 1}` : '') : '–'}</p>
    ${f ? `<table>${Object.entries(f).map(([k, v]) => `<tr><td class="code">${esc(k)}</td><td>${esc(v ?? '?')}</td></tr>`).join('')}</table>` : '<p class="hint">No features extracted.</p>'}
  </div>`;
}

function assign(label) {
  const ids = [...ui.selection];
  if (!ids.length) return;
  act(() => api('POST', '/api/labels', { ids, label }), `${label ? 'Labeled' : 'Cleared'} ${ids.length} image(s)`);
}

document.addEventListener('keydown', (e) => {
  if (ui.tab !== 'label' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if (e.key === '0') assign(null);
  const n = Number(e.key);
  if (n >= 1 && n <= S.classes.length) assign(S.classes[n - 1]);
});

// ------------------------------------------------------------------ process 4: [tool evaluate] importance, [human modify] rules, re-assign + evaluate
function draftRules() {
  try { ui.draftError = null; return parseRules(ui.draftText, { classes: S.classes, predicates: S.predicateConfig.predicates.map((p) => p.name) }); }
  catch (e) { ui.draftError = e.message; return null; }
}
function setDraftFromRules(rules) { ui.draftText = formatRules(rules); ui.preview = null; render(); }

async function runPreview() {
  if (!draftRules()) { render(); return; }
  try { ui.preview = await api('POST', '/api/rules/preview', { rulesText: ui.draftText }); }
  catch (e) { ui.draftError = e.message; }
  render();
}

function renderRules(view) {
  if (!S.rules.length && !ui.draftText) {
    view.innerHTML = '<section><h2>No rules yet</h2><p class="hint">Label some images and learn rules first (tab 2). You can also type rules yourself:</p><button id="blank">Start writing rules</button></section>';
    $('#blank').onclick = () => { ui.draftText = S.classes.length ? `ELSE ${S.classes[0]}` : ''; render(); };
    return;
  }
  if (ui.draftText === null) ui.draftText = S.rulesText;
  const dirty = ui.draftText.trim() !== S.rulesText.trim();
  const rules = draftRules();
  const acc = ui.preview?.ruleAccuracy ?? (!dirty ? S.ruleAccuracy : null);
  const cur = S.ruleAccuracy?.overall;
  const delta = (a, b) => (a === undefined || b === undefined || a === null || b === null || !dirty) ? ''
    : `<span class="delta ${a > b ? 'up' : a < b ? 'down' : ''}">${a > b ? '+' : ''}${Math.round((a - b) * 100)} pts</span>`;
  const maxGain = Math.max(0.0001, ...S.importance.map((x) => x.infoGain));
  const preds = S.predicateConfig.predicates;

  view.innerHTML = `
  <div class="cols" style="grid-template-columns:minmax(0,1fr) 400px">
    <div>
      <section>
        <h2>Rules <span class="hint">— first matching rule assigns the label · edit the text or use the table</span></h2>
        <textarea id="dsl" rows="${Math.max(6, ui.draftText.split('\n').length + 1)}" class="code" spellcheck="false">${esc(ui.draftText)}</textarea>
        <div class="hint">Syntax: <span class="code">IF pred &gt;= 2 AND other_pred = true THEN class</span> · <span class="code">ELSE class</span> · start a line with <span class="code">#</span> to disable it. Operators: = != &gt;= &lt;= &gt; &lt;</div>
        ${ui.draftError ? `<div class="errors">${esc(ui.draftError)}</div>` : ''}
        <div class="row" style="margin-top:8px">
          <button id="preview" ${rules ? '' : 'disabled'}>Preview on data</button>
          <button id="accept" class="primary" ${rules && dirty ? '' : 'disabled'}>Accept edited rules</button>
          <button id="discard" ${dirty ? '' : 'disabled'}>Discard edits</button>
          <button id="addRule">+ Add rule</button>
          ${dirty ? '<span class="hint">unsaved edits</span>' : ''}
        </div>
      </section>
      <section>
        <h2>Rule table ${dirty && !ui.preview ? '<span class="hint">— press Preview to score the edited rules</span>' : ''}</h2>
        ${rules ? `<table>
          <tr><th>#</th><th>on</th><th>conditions</th><th>class</th><th title="manual labels this rule came from">support</th><th>pool hits</th><th>holdout precision</th><th></th></tr>
          ${rules.map((r, i) => {
            const st = acc?.perRule[i];
            return `<tr class="${r.enabled ? '' : 'disabled'}"><td>R${i + 1}</td>
              <td><input type="checkbox" data-toggle="${i}" ${r.enabled ? 'checked' : ''}/></td>
              <td>${r.isDefault ? '<span class="code">ELSE</span>' : r.conds.map((c, j) => `<span class="cond">${esc(formatCond(c))}<button data-dropcond="${i}:${j}" title="remove condition">✕</button></span>`).join('')}</td>
              <td><select data-relabel="${i}">${S.classes.map((c) => `<option ${c === r.label ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
              <td>${supportOf(r) ?? '–'}</td>
              <td>${st ? st.poolCoverage : '–'}</td>
              <td>${st ? `<div class="row"><div class="bar" style="width:80px"><div style="width:${(st.precision ?? 0) * 100}%;background:${(st.precision ?? 0) >= 0.8 ? 'var(--good)' : 'var(--warn)'}"></div></div> ${pct(st.precision)} <span class="hint">${st.holdoutCorrect}/${st.holdoutFired}</span></div>` : '–'}</td>
              <td><button data-up="${i}" ${i ? '' : 'disabled'} title="move up">↑</button><button data-delrule="${i}" class="danger" title="delete rule">✕</button></td></tr>`;
          }).join('')}
        </table>` : '<p class="hint">Fix the syntax error to see the table.</p>'}
        ${acc ? `<div style="margin-top:12px">
          <div class="metric"><b>${pct(acc.overall.accuracy)} ${delta(acc.overall.accuracy, cur?.accuracy)}</b><span>holdout accuracy</span></div>
          <div class="metric"><b>${pct(acc.overall.coverage)} ${delta(acc.overall.coverage, cur?.coverage)}</b><span>holdout coverage</span></div>
          <div class="metric"><b>${pct(acc.overall.precision)}</b><span>precision when covered</span></div>
          <div class="metric"><b>${pct(acc.overall.poolCoverage)}</b><span>pool labeled</span></div>
          ${ui.preview ? `<div class="metric"><b>${ui.preview.changed.length}</b><span>pool labels change</span></div>` : ''}
        </div>
        ${renderConfusion(acc.confusion)}` : ''}
        ${ui.preview?.changed.length ? `<h3>Pool images whose label changes</h3><div class="row">${ui.preview.changed.slice(0, 40).map((id) => {
          const im = S.images.find((i) => i.id === id);
          return im ? `<div title="${esc(im.name)}"><img class="thumb" src="/images/${im.file}"/>${chip(S.autoLabels[id]?.label, true)}→${chip(ui.preview.autoLabels[id].label, true)}</div>` : '';
        }).join('')}</div>` : ''}
      </section>
    </div>
    <div>
      <div class="panel">
        <h2>Predicate importance</h2>
        <p class="hint"><b>Δ acc</b>: holdout accuracy lost if every condition on the predicate is dropped from the current rules. <b>info gain</b>: how much the predicate's raw values say about the holdout labels.</p>
        <table>
          <tr><th>predicate</th><th>rules</th><th>Δ acc</th><th>info gain</th><th></th></tr>
          ${[...S.importance].sort((a, b) => b.ablation - a.ablation || b.infoGain - a.infoGain).map((x) => `<tr>
            <td class="code">${esc(x.predicate)}</td><td>${x.usedInRules}</td>
            <td class="${x.ablation > 0 ? 'delta up' : x.ablation < 0 ? 'delta down' : ''}">${x.ablation ? (x.ablation > 0 ? '+' : '') + Math.round(x.ablation * 100) : '0'}</td>
            <td><div class="bar" style="width:90px"><div style="width:${(100 * x.infoGain) / maxGain}%;background:var(--accent)"></div></div></td>
            <td><button data-usepred="${esc(x.predicate)}" title="add a rule using this predicate" style="white-space:nowrap">+ rule</button></td></tr>`).join('')}
        </table>
      </div>
    </div>
  </div>`;

  const dsl = $('#dsl');
  dsl.addEventListener('input', () => {
    ui.draftText = dsl.value; ui.preview = null;
    clearTimeout(renderRules.t); renderRules.t = setTimeout(render, 700); // refresh table while typing
  });
  $('#preview').onclick = runPreview;
  $('#accept').onclick = () => act(async () => {
    const r = await api('POST', '/api/rules/accept', { rulesText: ui.draftText });
    ui.draftText = r.rulesText; ui.preview = null;
    return r;
  }, 'Edited rules accepted and re-applied');
  $('#discard').onclick = () => { ui.draftText = S.rulesText; ui.preview = null; ui.draftError = null; render(); };
  $('#addRule').onclick = () => {
    const p = preds[0];
    ui.draftText = `IF ${p ? `${p.name} = ${p.type === 'boolean' ? 'true' : p.type === 'count' ? 1 : p.options[0]}` : 'pred = true'} THEN ${S.classes[0] ?? 'class'}\n${ui.draftText}`;
    ui.preview = null; render();
  };
  if (!rules) return;
  const edit = (fn) => { fn(rules); setDraftFromRules(rules); runPreview(); };
  view.querySelectorAll('[data-toggle]').forEach((el) => (el.onchange = () => edit((rs) => (rs[+el.dataset.toggle].enabled = el.checked))));
  view.querySelectorAll('[data-relabel]').forEach((el) => (el.onchange = () => edit((rs) => (rs[+el.dataset.relabel].label = el.value))));
  view.querySelectorAll('[data-delrule]').forEach((el) => (el.onclick = () => edit((rs) => rs.splice(+el.dataset.delrule, 1))));
  view.querySelectorAll('[data-up]').forEach((el) => (el.onclick = () => edit((rs) => { const i = +el.dataset.up; [rs[i - 1], rs[i]] = [rs[i], rs[i - 1]]; })));
  view.querySelectorAll('[data-dropcond]').forEach((el) => (el.onclick = () => edit((rs) => {
    const [i, j] = el.dataset.dropcond.split(':').map(Number);
    rs[i].conds.splice(j, 1);
    if (!rs[i].conds.length) rs[i].isDefault = true;
  })));
  view.querySelectorAll('[data-usepred]').forEach((el) => (el.onclick = () => {
    const p = preds.find((x) => x.name === el.dataset.usepred);
    const v = p.type === 'boolean' ? 'true' : p.type === 'count' ? '1' : p.options[0];
    ui.draftText = `IF ${p.name} ${p.type === 'count' ? '>=' : '='} ${v} THEN ${S.classes[0]}\n${ui.draftText}`;
    ui.preview = null; render();
  }));
}

/** Training support of a draft rule: carried over from the learned rule with the same text. */
function supportOf(r) {
  const key = formatRules([{ ...r, enabled: true }]);
  return S.rules.find((x) => formatRules([{ ...x, enabled: true }]) === key)?.support;
}

function renderConfusion(conf) {
  const cols = [...S.classes, '(none)'];
  return `<h3>Holdout confusion (rows: truth, columns: rules)</h3><table style="width:auto">
    <tr><th></th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>
    ${S.classes.map((t) => `<tr><th>${esc(t)}</th>${cols.map((c) => {
      const n = conf[t]?.[c] || 0;
      return `<td style="text-align:center;${n && c === t ? 'background:#e6f4ea' : n ? 'background:#fdecec' : ''}">${n || ''}</td>`;
    }).join('')}</tr>`).join('')}</table>`;
}

// ------------------------------------------------------------------ history: compare / restore rounds
function renderHistory(view) {
  const R = S.rounds;
  if (!R.length) { view.innerHTML = '<section><h2>No rounds yet</h2><p class="hint">Every time rules are learned or edited, a round is recorded here.</p></section>'; return; }
  const sel = R.find((r) => r.round === ui.activeRound) || R[R.length - 1];
  const w = 640, h = 180, pad = 30;
  const x = (i) => pad + (R.length === 1 ? (w - 2 * pad) / 2 : (i * (w - 2 * pad)) / (R.length - 1));
  const y = (v) => h - pad - (v ?? 0) * (h - 2 * pad);
  const line = (key, color) => `<polyline fill="none" stroke="${color}" stroke-width="2" points="${R.map((r, i) => `${x(i)},${y(r.overall?.[key])}`).join(' ')}"/>`
    + R.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.overall?.[key])}" r="${r.round === sel.round ? 5 : 3}" fill="${color}"/>`).join('');
  view.innerHTML = `
  <section>
    <h2>Holdout performance by round</h2>
    <svg width="${w}" height="${h}" style="max-width:100%">
      ${[0, 0.5, 1].map((t) => `<line x1="${pad}" x2="${w - pad}" y1="${y(t)}" y2="${y(t)}" stroke="#e2e5ea"/><text x="2" y="${y(t) + 4}" font-size="10" fill="#6b7480">${t * 100}%</text>`).join('')}
      ${line('accuracy', '#3b5bdb')}${line('coverage', '#2b8a3e')}
      ${R.map((r, i) => `<text x="${x(i)}" y="${h - 8}" font-size="10" text-anchor="middle" fill="#6b7480">${r.round}</text>`).join('')}
    </svg>
    <div class="hint"><span style="color:#3b5bdb">■</span> accuracy &nbsp; <span style="color:#2b8a3e">■</span> coverage</div>
  </section>
  <div class="cols even">
    <section><table>
      <tr><th>round</th><th>source</th><th>labels</th><th>accuracy</th><th>coverage</th><th>time</th></tr>
      ${[...R].reverse().map((r) => `<tr class="clickable ${r.round === sel.round ? 'active' : ''}" data-round="${r.round}"><td>${r.round}</td><td>${esc(r.source)}</td><td>${r.nManual}</td>
        <td>${pct(r.overall?.accuracy)}</td><td>${pct(r.overall?.coverage)}</td><td class="hint">${new Date(r.at).toLocaleTimeString()}</td></tr>`).join('')}
    </table></section>
    <section><h2>Round ${sel.round} rules</h2>
      <pre class="code" style="white-space:pre-wrap">${esc(sel.rulesText)}</pre>
      <button id="restore" ${sel.rulesText === S.rulesText ? 'disabled' : ''}>Restore these rules</button>
    </section>
  </div>`;
  view.querySelectorAll('[data-round]').forEach((tr) => (tr.onclick = () => { ui.activeRound = +tr.dataset.round; render(); }));
  $('#restore').onclick = () => act(async () => { const r = await api('POST', '/api/rules/restore', { round: sel.round }); ui.draftText = null; return r; }, 'Rules restored');
}

// ------------------------------------------------------------------ boot
S = await api('GET', '/api/state');
render();
poll();
