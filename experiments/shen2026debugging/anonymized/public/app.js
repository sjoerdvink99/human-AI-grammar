// System X frontend. State names follow design.json identifiers (without version).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const state = {
  request: '',        // r1
  startCode: '',      // r2
  refImages: [],      // r3*
  brief: '',          // r4
  rounds: [],         // P2 (round 1) and P4 (rounds 2+): { n, ctx, aspects r5*, patterns r6*, concepts r7*, variants [{code r8|r16, image r9|r17, report}] }
  activeRound: 0,
  selected: null,     // { round, index, code r10|r18, generatedCode, image r11|r19, imageWidth, imageHeight, report r20 }
  regions: [],        // r12
  comment: '',        // r13
  revision: '',       // r14
  record: null,       // r15
};

async function api(path, body) {
  const res = await fetch(path, body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok || data.error) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 6000);
}
async function busy(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin"></span>${label}`;
  try { return await fn(); } catch (e) { toast(e.message); } finally { btn.disabled = false; btn.textContent = old; }
}

/* ---------------- Process 1: [model_1 translate]~ then [human modify] ---------------- */
$('refImages').addEventListener('change', () => {
  $('refThumbs').innerHTML = [...$('refImages').files].map((f) => `<img src="${URL.createObjectURL(f)}" alt="${esc(f.name)}">`).join('');
});

$('btnTranslate').addEventListener('click', () => busy($('btnTranslate'), 'Translating…', async () => {
  state.request = $('request').value.trim();
  state.startCode = $('startCode').value;
  if (!state.request) throw new Error('Write a request first.');
  const fd = new FormData();
  fd.append('request', state.request);
  fd.append('startCode', state.startCode);
  [...$('refImages').files].forEach((f) => fd.append('refImages', f));
  const { brief, refImages } = await api('/api/translate', fd);
  state.refImages = refImages;
  state.brief = brief;
  $('brief').value = brief;
  $('briefBox').hidden = false;
  $('brief').focus();
}));

// [human modify] r4 — the textarea is the editor; committed on "Generate designs".
$('btnGenerate').addEventListener('click', () => {
  state.brief = $('brief').value.trim();
  if (!state.brief) return toast('The brief is empty.');
  runRound(state.brief); // Process 2 continues from r4
});

/* ---------------- Processes 2 and 4: generate → match → compose → generate → execute ---------------- */
async function runRound(ctx) {
  const round = { n: state.rounds.length + 1, ctx, status: 'aspects', aspects: [], patterns: [], concepts: [], variants: [], error: null };
  state.rounds.push(round);
  state.activeRound = state.rounds.length - 1;
  $('rounds').hidden = false;
  renderRounds();
  $('rounds').scrollIntoView({ behavior: 'smooth' });
  const step = (s) => { round.status = s; renderRounds(); };
  try {
    round.aspects = (await api('/api/aspects', { ctx })).aspects;                                       // [model_2 generate]~ → r5*
    step('match');
    round.patterns = (await api('/api/match', { aspects: round.aspects })).patterns;                    // [tool_1 match] → r6*
    step('concepts');
    round.concepts = (await api('/api/concepts', { ctx, aspects: round.aspects, patterns: round.patterns })).concepts; // [model_2 compose]~ → r7*
    round.variants = round.concepts.map((concept) => ({ concept, status: 'code' }));
    step('code');
    await Promise.all(round.variants.map((v) => buildVariant(round, v)));                               // [model_2 generate]~ → r8*/r16*, [tool_2 execute] → r9*/r17*
    step('done');
  } catch (e) {
    round.error = e.message;
    step('error');
    toast(e.message);
  }
}

async function buildVariant(round, v) {
  v.status = 'code'; v.error = null; renderRounds();
  try {
    v.code = (await api('/api/code', { ctx: round.ctx, concept: v.concept, patterns: round.patterns })).code;
    v.status = 'render'; renderRounds();
    Object.assign(v, await api('/api/render', { code: v.code }));
    v.status = 'done';
  } catch (e) {
    v.status = 'error'; v.error = e.message;
  }
  renderRounds();
}

const STEPS = [
  ['aspects', 'Design aspects', 'r5*', 'model_2 generate'],
  ['match', 'Matched patterns', 'r6*', 'tool_1 match'],
  ['concepts', 'Concepts', 'r7*', 'model_2 compose'],
  ['code', 'Designs', 'r8* / r9*', 'model_2 generate + tool_2 execute'],
];

function renderRounds() {
  $('roundTabs').innerHTML = state.rounds.map((r, i) =>
    `<button class="tab ${i === state.activeRound ? 'active' : ''}" data-round="${i}">Round ${r.n}${r.status !== 'done' && r.status !== 'error' ? ' <span class="spin"></span>' : ''}</button>`).join('');
  const r = state.rounds[state.activeRound];
  if (!r) return;
  const idx = STEPS.findIndex(([k]) => k === r.status);
  const stepState = (i) => (r.status === 'done' || i < idx ? 'done' : i === idx ? (r.status === 'error' ? 'error' : 'run') : r.status === 'error' && idx < 0 ? 'done' : 'todo');
  const ctxHtml = typeof r.ctx === 'string'
    ? `<p class="ctx"><b>From brief <code>r4</code>:</b> ${esc(r.ctx.slice(0, 280))}${r.ctx.length > 280 ? '…' : ''}</p>`
    : `<p class="ctx"><b>From record <code>r15</code>:</b> ${esc(r.ctx.revision)}</p>`;
  $('roundView').innerHTML = `
    ${ctxHtml}
    <ol class="pipeline">${STEPS.map(([, label, id, actor], i) => `<li class="${stepState(i)}"><b>${label}</b> <code>${id}</code><small>${actor}</small></li>`).join('')}</ol>
    ${r.error ? `<p class="err">${esc(r.error)} <button data-retry-round>Retry round</button></p>` : ''}
    <div class="cols3">
      <div><h3>Aspects <code>r5*</code></h3><ul class="items">${r.aspects.map((a) => `<li>${esc(a)}</li>`).join('') || '<li class="muted">…</li>'}</ul></div>
      <div><h3>Patterns <code>r6*</code></h3><ul class="items">${r.patterns.map((p) => `<li title="${esc(p.text)}\n\nmatched: ${esc(p.aspect)}"><b>${esc(p.name)}</b> <span class="score">${p.score}</span><br><small>${esc(p.text)}</small></li>`).join('') || '<li class="muted">…</li>'}</ul></div>
      <div><h3>Concepts <code>r7*</code></h3><ul class="items">${r.concepts.map((c) => `<li>${esc(c)}</li>`).join('') || '<li class="muted">…</li>'}</ul></div>
    </div>
    <h3>Designs <code>${r.n === 1 ? 'r8* + r9*' : 'r16* + r17*'}</code> — click one to select it</h3>
    <div class="gallery">${r.variants.map((v, i) => variantCard(r, v, i)).join('') || '<p class="muted">Waiting for concepts…</p>'}</div>`;
}

function variantCard(r, v, i) {
  const sel = state.selected && state.selected.round === state.activeRound && state.selected.index === i;
  const title = v.concept.split(' — ')[0];
  let body;
  if (v.status === 'done') body = `<div class="shot"><img src="${v.image}" alt="${esc(title)}"></div>`;
  else if (v.status === 'error') body = `<div class="shot err">${esc(v.error)}<br><button data-retry="${i}">Regenerate</button></div>`;
  else body = `<div class="shot loading"><span class="spin"></span>${v.status === 'code' ? 'Writing code…' : 'Rendering…'}</div>`;
  const rep = v.report ? `<small class="${v.report.ok ? 'ok' : 'warn'}">${v.report.ok ? '✓ renders cleanly' : `⚠ ${v.report.consoleErrors.length} error(s)`} · ${v.report.elementCount} elements</small>` : '';
  return `<article class="card ${sel ? 'selected' : ''} ${v.status === 'done' ? 'pickable' : ''}" data-pick="${i}">
    ${body}<h4>${esc(title)}</h4>${rep}
    ${v.status === 'done' ? `<button data-retry="${i}" class="small">Regenerate</button>` : ''}</article>`;
}

$('roundTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-round]');
  if (b) { state.activeRound = +b.dataset.round; renderRounds(); }
});
$('roundView').addEventListener('click', (e) => {
  const r = state.rounds[state.activeRound];
  const retry = e.target.closest('[data-retry]');
  if (retry) { e.stopPropagation(); return buildVariant(r, r.variants[+retry.dataset.retry]); }
  if (e.target.closest('[data-retry-round]')) { state.rounds.splice(state.activeRound, 1); return runRound(r.ctx); }
  const card = e.target.closest('[data-pick]');
  if (card && r.variants[+card.dataset.pick]?.status === 'done') selectVariant(state.activeRound, +card.dataset.pick);
});

/* ---------------- Process 3 / 4: [human select] → [human specify] → [model_2 compose]~ → [human modify] → [tool_3 compose] ---------------- */
function selectVariant(roundIdx, index) {
  const v = state.rounds[roundIdx].variants[index];
  state.selected = { round: roundIdx, index, code: v.code, generatedCode: v.code, image: v.image, imageWidth: v.imageWidth, imageHeight: v.imageHeight, report: v.report };
  state.regions = [];
  state.revision = '';
  $('comment').value = '';
  $('revisionBox').hidden = true;
  $('workspace').hidden = false;
  $('selLabel').textContent = `— round ${state.rounds[roundIdx].n}, “${v.concept.split(' — ')[0]}”`;
  renderRounds();
  renderSelected();
  $('workspace').scrollIntoView({ behavior: 'smooth' });
}

function renderSelected() {
  const s = state.selected;
  $('markImg').src = s.image;
  $('codePreview').src = s.image;
  $('codeEditor').value = s.code;
  renderReport(s.report);
  renderRegions();
}

// [human specify] r12: drag rectangles on the screenshot (stored in page pixels)
let drag = null;
const layer = $('markLayer');
const scale = () => state.selected.imageWidth / $('markImg').clientWidth;
layer.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.box')) return;
  const rect = layer.getBoundingClientRect();
  drag = { x0: e.clientX - rect.left, y0: e.clientY - rect.top, el: document.createElement('div') };
  drag.el.className = 'box drawing';
  layer.appendChild(drag.el);
  layer.setPointerCapture(e.pointerId);
});
layer.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const rect = layer.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  Object.assign(drag.el.style, { left: Math.min(x, drag.x0) + 'px', top: Math.min(y, drag.y0) + 'px', width: Math.abs(x - drag.x0) + 'px', height: Math.abs(y - drag.y0) + 'px' });
});
layer.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const rect = layer.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const k = scale();
  const w = Math.abs(x - drag.x0), h = Math.abs(y - drag.y0);
  if (w > 6 && h > 6) state.regions.push({ x: Math.min(x, drag.x0) * k, y: Math.min(y, drag.y0) * k, w: w * k, h: h * k });
  drag = null;
  renderRegions();
});
layer.addEventListener('click', (e) => {
  const b = e.target.closest('.box[data-i]');
  if (b) { state.regions.splice(+b.dataset.i, 1); renderRegions(); }
});
function renderRegions() {
  const k = scale() || 1;
  layer.innerHTML = state.regions.map((r, i) => `<div class="box" data-i="${i}" title="click to remove" style="left:${r.x / k}px;top:${r.y / k}px;width:${r.w / k}px;height:${r.h / k}px"><span>${i + 1}</span></div>`).join('');
}
$('markImg').addEventListener('load', renderRegions);
window.addEventListener('resize', () => state.selected && renderRegions());

const roundCtx = () => state.rounds[state.selected.round].ctx;

$('btnRevision').addEventListener('click', () => busy($('btnRevision'), 'Composing…', async () => {
  state.comment = $('comment').value.trim();
  const s = state.selected;
  const { revision } = await api('/api/revision', {
    ctx: roundCtx(), code: s.code, image: s.image, imageSize: { width: s.imageWidth, height: s.imageHeight }, regions: state.regions, comment: state.comment,
  });
  state.revision = revision;
  $('revision').value = revision;
  $('revisionBox').hidden = false;
  $('revision').focus();
}));

// [human modify] r14 then [tool_3 compose] → r15, and Process 4 continues from r15 (loop).
$('btnNextRound').addEventListener('click', () => busy($('btnNextRound'), 'Composing record…', async () => {
  state.revision = $('revision').value.trim();
  const ctx = roundCtx();
  const previous = typeof ctx === 'string' ? null : ctx;
  const { record } = await api('/api/record', {
    brief: previous ? previous.brief : ctx,
    baseCode: state.selected.code,
    revision: state.revision,
    regions: state.regions,
    round: state.rounds[state.selected.round].n,
    previous,
  });
  state.record = record;
  $('recordJson').textContent = JSON.stringify({ ...record, baseCode: record.baseCode.slice(0, 400) + (record.baseCode.length > 400 ? ' …' : '') }, null, 2);
  $('recordBox').hidden = false;
  runRound(record);
}));

/* ---------------- Process 5: [tool_2 execute] → r20, [human modify] r10, execute again ---------------- */
document.querySelectorAll('#workspace .tabs .tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('#workspace .tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
  $('tab-feedback').hidden = t.dataset.tab !== 'feedback';
  $('tab-code').hidden = t.dataset.tab !== 'code';
  if (t.dataset.tab === 'feedback') renderRegions();
}));

function renderReport(r) {
  if (!r) { $('report').innerHTML = '<span class="muted">Not run yet.</span>'; return; }
  $('report').innerHTML = `<table>
    <tr><th>Status</th><td class="${r.ok ? 'ok' : 'warn'}">${r.ok ? 'No errors' : 'Errors'}</td></tr>
    <tr><th>Title</th><td>${esc(r.title) || '<span class="muted">(none)</span>'}</td></tr>
    <tr><th>Page size</th><td>${r.pageWidth} × ${r.pageHeight}px${r.truncatedScreenshot ? ' (screenshot truncated)' : ''}</td></tr>
    <tr><th>Elements</th><td>${r.elementCount}</td></tr>
    <tr><th>Horizontal overflow</th><td class="${r.horizontalOverflow ? 'warn' : ''}">${r.horizontalOverflow ? 'yes' : 'no'}</td></tr>
    <tr><th>Images without alt</th><td>${r.imagesMissingAlt}</td></tr>
    <tr><th>Render time</th><td>${r.renderMs} ms</td></tr>
    ${r.consoleErrors.length ? `<tr><th>Console errors</th><td class="warn">${r.consoleErrors.map(esc).join('<br>')}</td></tr>` : ''}
    ${r.blockedRequests.length ? `<tr><th>Blocked requests</th><td class="warn">${r.blockedRequests.map(esc).join('<br>')}</td></tr>` : ''}
  </table>`;
}

async function runCode(code) {
  const out = await api('/api/render', { code });
  Object.assign(state.selected, { code, image: out.image, imageWidth: out.imageWidth, imageHeight: out.imageHeight, report: out.report });
  state.regions = [];
  renderSelected();
}
$('btnRun').addEventListener('click', () => busy($('btnRun'), 'Running…', () => runCode($('codeEditor').value)));
$('btnRevert').addEventListener('click', () => busy($('btnRevert'), 'Reverting…', () => runCode(state.selected.generatedCode)));
$('codeEditor').addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') $('btnRun').click();
  if (e.key === 'Tab') { e.preventDefault(); const t = e.target, p = t.selectionStart; t.setRangeText('  ', p, t.selectionEnd, 'end'); }
});
