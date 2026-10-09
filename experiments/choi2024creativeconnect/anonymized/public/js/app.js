// System X front end. Identifiers in comments (r1, r7, ...) refer to design.json.
import { tool2ExtractLayout, tool4Compose, tool3ExpandRegion, tool3SelectLayouts, normBox, uid } from './tools.js';

const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(n.style, v); else if (v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};

const state = {
  session: null,
  reference: null,          // r1  {url, width, height}
  crops: [],                // r2* {url, file, name, box} + caption (r3)
  keywords: [],             // r4*
  groundings: [],           // r5*
  referenceLayout: null,    // r6
  selectedKeywords: [],     // r7* (selection into r4 / r9 / r10)
  selectedVersion: 0,
  layout: null,             // r8  {version, items:[{id, keyword, box}]}
  layoutHistory: [],        // earlier r8 versions (for undo)
  suggestions: [],          // r9*
  genSelection: new Set(),  // r11*
  region: null,             // r12
  regionMode: false,
  rounds: [],               // generation rounds (P4 / P5) with their ideas (r13..r19) and variations (P6)
};

// ---------------------------------------------------------------- helpers
async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function setStatus(msg, isError = false) { const s = $('#status'); s.textContent = msg || ''; s.classList.toggle('error', isError); }
const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const renderSize = () => {
  const r = state.reference; const W = 512;
  return { width: W, height: r ? Math.round((W * r.height) / r.width) : W };
};

// ---------------------------------------------------------------- Process 1
const P1_STEPS = [
  ['decompose', 'tool_1 decompose — crop reference'],
  ['caption', 'model_1 translate — caption crops'],
  ['keywords', 'model_2 extract — keywords'],
  ['ground', 'model_3 extract — locate keywords'],
  ['layout', 'tool_2 extract — reference layout'],
];
const pipe = {};
function renderPipeline() {
  $('#pipeline').replaceChildren(...P1_STEPS.map(([k, label]) => el('div', { class: pipe[k]?.status || 'pending' }, label, pipe[k]?.msg ? ` — ${pipe[k].msg}` : '')));
}
async function step(key, fn) {
  pipe[key] = { status: 'running' }; renderPipeline();
  try { const r = await fn(); pipe[key] = { status: 'done' }; renderPipeline(); return r; }
  catch (e) { pipe[key] = { status: 'error', msg: e.message }; renderPipeline(); throw e; }
}

$('#file').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
  Object.assign(state, { keywords: [], groundings: [], referenceLayout: null, selectedKeywords: [], layout: null, layoutHistory: [], suggestions: [], region: null });
  state.genSelection.clear();
  for (const k of Object.keys(pipe)) delete pipe[k];
  renderAll();
  setStatus('Analysing reference…');
  try {
    // tool_1 decompose: r1 -> r2*
    const d = await step('decompose', () => post('/api/p1/decompose', { image: dataUrl }));
    state.session = d.session;
    state.reference = { url: d.url, width: d.width, height: d.height };
    state.crops = d.crops.map((c) => ({ ...c, caption: null }));
    renderReference();
    // model_1 translate~: r2* -> r3* (one call per crop, in parallel)
    await step('caption', async () => {
      await Promise.all(state.crops.map(async (c) => {
        try { c.caption = (await post('/api/p1/caption', { session: state.session, file: c.file })).caption; }
        catch (e) { c.caption = ''; c.error = e.message; }
        renderReference();
      }));
      if (!state.crops.some((c) => c.caption)) throw new Error('no captions');
    });
    // model_2 extract: r3* -> r4*
    state.keywords = await step('keywords', async () => (await post('/api/p1/keywords', { captions: state.crops.map((c) => c.caption).filter(Boolean) })).keywords);
    renderKeywords();
    // model_3 extract: r1 + r4* -> r5*
    state.groundings = await step('ground', async () => (await post('/api/p1/ground', { session: state.session, keywords: state.keywords, width: d.width, height: d.height })).groundings);
    // tool_2 extract: r5* -> r6
    state.referenceLayout = await step('layout', async () => tool2ExtractLayout(state.groundings));
    renderAll();
    setStatus('Reference analysed. Select keywords to compose.');
  } catch (e) {
    setStatus(e.message, true);
    renderAll();
  }
});

function boxFor(keyword) {
  return state.referenceLayout?.items.find((i) => i.keyword.toLowerCase() === keyword.toLowerCase())?.box;
}

function renderReference() {
  const r = state.reference;
  $('#reference-view').classList.toggle('hidden', !r);
  if (!r) { $('#crops').replaceChildren(); return; }
  if ($('#reference-img').getAttribute('src') !== r.url) $('#reference-img').src = r.url;
  $('#reference-overlay').replaceChildren(...(state.referenceLayout?.items || []).map((it) =>
    el('div', { class: 'rbox', 'data-kw': it.keyword.toLowerCase(), style: pct(it.box) }, el('span', {}, it.keyword))));
  $('#crops').replaceChildren(...state.crops.map((c) => el('div', { class: 'crop' },
    el('img', { src: c.url, alt: c.name }),
    c.caption === null ? el('em', {}, 'captioning…') : c.error ? el('span', { class: 'err' }, c.error) : c.caption)));
}

const pct = (b) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });

// human select: r4* -> r7*
function renderKeywords() {
  if (!state.keywords.length) { $('#keywords').replaceChildren(el('p', { class: 'hint' }, 'Keywords appear after analysis.')); return; }
  const sel = new Set(state.selectedKeywords.map((s) => s.toLowerCase()));
  $('#keywords').replaceChildren(...state.keywords.map((kw) => el('button', {
    class: `chip ${sel.has(kw) ? 'on' : ''}`,
    title: boxFor(kw) ? 'located in the reference' : 'not located in the reference (placed freely)',
    onmouseenter: () => highlight(kw, true), onmouseleave: () => highlight(kw, false),
    onclick: () => toggleSelected(kw),
  }, kw, state.referenceLayout && !boxFor(kw) ? el('span', { class: 'nobox' }, '◌') : null)));
}
function highlight(kw, on) {
  document.querySelectorAll(`.rbox[data-kw="${CSS.escape(kw.toLowerCase())}"]`).forEach((b) => b.classList.toggle('hl', on));
}

function setSelected(next) {
  state.selectedKeywords = next;
  state.selectedVersion++;
  compose();
}
function toggleSelected(kw) {
  const has = state.selectedKeywords.some((s) => s.toLowerCase() === kw.toLowerCase());
  setSelected(has ? state.selectedKeywords.filter((s) => s.toLowerCase() !== kw.toLowerCase()) : [...state.selectedKeywords, kw]);
}

// tool_4 compose: r7* (+ r6, + r8) -> r8
function compose() {
  pushLayout(tool4Compose({ selected: state.selectedKeywords, referenceLayout: state.referenceLayout, layout: state.layout }));
  for (const k of [...state.genSelection]) if (!state.selectedKeywords.includes(k)) state.genSelection.delete(k);
  for (const k of state.selectedKeywords) if (!state.genSelection.has(k) && !state._seenGen?.has(k)) state.genSelection.add(k);
  state._seenGen = new Set(state.selectedKeywords);
  renderAll();
}
function pushLayout(next) {
  if (state.layout) state.layoutHistory.push(structuredClone(state.layout));
  if (state.layoutHistory.length > 50) state.layoutHistory.shift();
  state.layout = next;
}

$('#btn-undo').addEventListener('click', () => {
  const prev = state.layoutHistory.pop();
  if (!prev) return;
  state.layout = prev;
  state.selectedKeywords = prev.items.map((i) => i.keyword);
  renderAll();
});

// ---------------------------------------------------------------- canvas (r8, human modify; r12 human select)
function renderCanvas() {
  const c = $('#canvas');
  if (state.reference) c.style.aspectRatio = `${state.reference.width} / ${state.reference.height}`;
  c.classList.toggle('region-mode', state.regionMode);
  const kids = [];
  if ($('#show-ghost').checked && state.referenceLayout) {
    for (const it of state.referenceLayout.items) {
      kids.push(el('div', { class: 'ghost', style: pct(it.box), title: 'reference position (r6) — click in region mode to use as region',
        onpointerdown: (e) => { if (state.regionMode) { e.stopPropagation(); setRegion({ ...it.box }); } } }, it.keyword));
    }
  }
  for (const it of state.layout?.items || []) {
    const b = el('div', { class: 'box', style: pct(it.box) },
      el('span', { class: 'lbl' }, it.keyword),
      el('button', { class: 'del', title: 'remove from canvas', onpointerdown: (e) => e.stopPropagation(), onclick: () => toggleSelected(it.keyword) }, '×'),
      el('div', { class: 'rs' }));
    b.addEventListener('pointerdown', (e) => startDrag(e, it, e.target.classList.contains('rs') ? 'resize' : 'move'));
    kids.push(b);
  }
  if (state.region) kids.push(el('div', { class: 'region', style: pct(state.region) }, el('span', {}, 'region')));
  if (!kids.length) kids.push(el('p', { class: 'hint center' }, 'Select keywords to compose a layout.'));
  c.replaceChildren(...kids);
  $('#btn-undo').disabled = !state.layoutHistory.length;
  $('#layout-version').textContent = state.layout ? `layout v${state.layout.version}` : '';
  $('#btn-region').classList.toggle('on', state.regionMode);
  $('#btn-clear-region').disabled = !state.region;
}

function canvasPoint(e) {
  const r = $('#canvas').getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}

function startDrag(e, item, kind) {
  if (state.regionMode) return; // region drawing takes over
  e.preventDefault(); e.stopPropagation();
  const start = canvasPoint(e), orig = { ...item.box };
  let moved = false;
  const next = structuredClone(state.layout);
  const target = next.items.find((i) => i.id === item.id);
  const onMove = (ev) => {
    const p = canvasPoint(ev), dx = p.x - start.x, dy = p.y - start.y;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 0.005) return;
    if (!moved) { moved = true; next.version = state.layout.version + 1; pushLayout(next); }
    target.box = kind === 'move'
      ? normBox({ x: Math.min(1 - orig.w, Math.max(0, orig.x + dx)), y: Math.min(1 - orig.h, Math.max(0, orig.y + dy)), w: orig.w, h: orig.h })
      : normBox({ ...orig, w: orig.w + dx, h: orig.h + dy });
    renderCanvas();
  };
  const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (moved) renderAll(); };
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
}

$('#canvas').addEventListener('pointerdown', (e) => {
  if (!state.regionMode) return;
  e.preventDefault();
  const s = canvasPoint(e);
  const onMove = (ev) => {
    const p = canvasPoint(ev);
    state.region = normBox({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
    renderCanvas();
  };
  const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (state.region) setRegion(state.region); };
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
});
function setRegion(r) { state.region = normBox(r); state.regionMode = false; renderAll(); }
$('#btn-region').addEventListener('click', () => { state.regionMode = !state.regionMode; renderCanvas(); });
$('#btn-clear-region').addEventListener('click', () => { state.region = null; renderAll(); });
$('#show-ghost').addEventListener('change', renderCanvas);

// ---------------------------------------------------------------- Process 2: expand
$('#btn-expand').addEventListener('click', async () => {
  const btn = $('#btn-expand'); btn.disabled = true; btn.textContent = 'Suggesting…';
  try {
    // model_2 expand~: r8 + r7* -> r9*
    state.suggestions = (await post('/api/p2/expand', { selected: state.selectedKeywords })).suggestions;
    setStatus('');
  } catch (e) { setStatus(e.message, true); }
  btn.textContent = 'Suggest again';
  renderAll();
});
function renderSuggestions() {
  const sel = new Set(state.selectedKeywords.map((s) => s.toLowerCase()));
  // human select: r9* -> r7_2 ; tool_4 compose -> r8_3
  $('#suggestions').replaceChildren(...state.suggestions.map((kw) => el('button', {
    class: `chip ${sel.has(kw) ? 'on' : ''}`, onclick: () => toggleSelected(kw),
  }, sel.has(kw) ? '✓ ' : '+ ', kw)));
}

// ---------------------------------------------------------------- Process 3: specify
$('#form-custom').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#custom-keyword');
  const kw = input.value.trim().toLowerCase().replace(/\s+/g, ' ');   // r10
  if (!kw) return;
  input.value = '';
  if (!state.selectedKeywords.some((s) => s.toLowerCase() === kw)) setSelected([...state.selectedKeywords, kw]);  // r7_3, r8_4
});

// ---------------------------------------------------------------- Processes 4/5: generate
function renderGenPanel() {
  const kws = state.selectedKeywords;
  $('#gen-keywords').replaceChildren(...(kws.length ? kws.map((kw) => el('label', {},
    el('input', { type: 'checkbox', checked: state.genSelection.has(kw), onchange: (e) => { e.target.checked ? state.genSelection.add(kw) : state.genSelection.delete(kw); renderGenPanel(); } }),
    ' ', kw)) : [el('p', { class: 'hint' }, 'Keywords on the canvas appear here.')]));
  const r = state.region;
  $('#region-info').textContent = r ? `Region: ${Math.round(r.w * 100)}% × ${Math.round(r.h * 100)}% at (${Math.round(r.x * 100)}%, ${Math.round(r.y * 100)}%)` : 'No region drawn — use “Draw region” on the canvas for region generation.';
  const n = [...state.genSelection].length;
  $('#btn-gen-region').disabled = !(n && r);
  $('#btn-gen-free').disabled = !n;
}

$('#btn-gen-region').addEventListener('click', () => runRound('region'));
$('#btn-gen-free').addEventListener('click', () => runRound('free'));

async function runRound(mode) {
  const keywords = state.selectedKeywords.filter((k) => state.genSelection.has(k));   // r11*
  const region = mode === 'region' ? { ...state.region } : null;                      // r12
  const round = { id: uid('round'), mode, keywords, region, status: 'Generating ideas…', ideas: [], candidates: [] };
  state.rounds.unshift(round);
  renderRounds();
  try {
    // model_4 generate~: r11* (+ r12) -> r13* + r14*
    const ideas = (await post('/api/ideas', { keywords, region })).ideas;
    round.ideas = ideas.map((i) => ({ ...i, id: uid('idea'), stage: 'layout', variations: [] }));
    round.status = mode === 'region' ? 'Matching objects to layouts…' : 'Generating layouts…';
    renderRounds();
    const { width, height } = renderSize();
    if (mode === 'region') {
      // tool_3 expand: r12 -> r15*
      const k = Math.max(...round.ideas.map((i) => i.spec.objects.length));
      round.candidates = tool3ExpandRegion(region, k);
      // model_4 match: r14* + r15* -> r16*
      await Promise.all(round.ideas.map(async (idea) => {
        try { idea.layout = (await post('/api/match', { description: idea.description, spec: idea.spec, candidates: round.candidates, mode: 'choose' })).match; idea.stage = 'render'; }
        catch (e) { idea.error = e.message; }
        renderRounds();
      }));
    } else {
      // model_4 generate~: r13* + r14* -> r19*
      const layouts = (await post('/api/layouts', { ideas: round.ideas, aspect: width / height })).layouts;
      round.ideas.forEach((idea, i) => { idea.layout = layouts[i]; idea.stage = 'render'; });
    }
    round.status = 'Rendering…';
    renderRounds();
    // model_5 generate~ -> r17* ; model_6 translate -> r18*
    await Promise.all(round.ideas.filter((i) => i.layout).map((idea) => renderIdea(idea, width, height)));
    round.status = '';
  } catch (e) {
    round.status = `Error: ${e.message}`;
  }
  renderRounds();
}

async function renderIdea(target, width, height, src = target) {
  try {
    target.stage = 'render'; renderRounds();
    target.render = (await post('/api/render', { description: src.description, spec: src.spec, layout: target.layout, width, height })).svg;
    target.stage = 'sketch'; renderRounds();
    target.sketch = (await post('/api/sketch', { svg: target.render })).svg;
    target.stage = 'done';
  } catch (e) { target.error = e.message; }
  renderRounds();
}

// ---------------------------------------------------------------- Process 6: variations
async function runVariations(round, idea) {
  // human select: r20 (description) + r21 (spec) + r15*
  const source = { description: idea.description, spec: idea.spec };
  // tool_3 select: r15* -> r22*
  const layouts = tool3SelectLayouts(round.candidates, idea.layout?.layoutId, 3);
  const batch = { id: uid('var'), status: 'Matching…', items: [] };
  idea.variations.unshift(batch);
  renderRounds();
  try {
    // model_4 match: r20 + r21 + r22* -> r16_2*
    const matches = (await post('/api/match', { ...source, candidates: layouts, mode: 'each' })).match;
    batch.items = matches.map((m) => ({ id: uid('v'), layout: m, stage: 'render' }));
    batch.status = 'Rendering…';
    renderRounds();
    const { width, height } = renderSize();
    // model_5 generate~ -> r17_3* ; model_6 translate -> r23*
    await Promise.all(batch.items.map((v) => renderIdea(v, width, height, source)));
    batch.status = '';
  } catch (e) { batch.status = `Error: ${e.message}`; }
  renderRounds();
}

// ---------------------------------------------------------------- results view
function layoutMini(layout) {
  const { width, height } = renderSize();
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('class', 'mini');
  for (const it of layout.items) {
    const r = document.createElementNS(ns, 'rect');
    Object.entries({ x: it.box.x * width, y: it.box.y * height, width: it.box.w * width, height: it.box.h * height, fill: 'rgba(59,91,219,.12)', stroke: '#3b5bdb', 'stroke-width': 3 }).forEach(([k, v]) => r.setAttribute(k, v));
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', it.box.x * width + 6); t.setAttribute('y', it.box.y * height + 26); t.setAttribute('font-size', 24); t.setAttribute('fill', '#1e3a8a');
    t.textContent = it.keyword;
    svg.append(r, t);
  }
  return svg;
}

const STAGE_TEXT = { layout: 'laying out…', render: 'rendering image…', sketch: 'translating to sketch…' };
function imageBox(item) {
  if (item.error) return el('div', { class: 'img err' }, item.error);
  const showRender = item.showRender && item.render;
  const svg = showRender ? item.render : item.sketch;
  if (!svg) return el('div', { class: 'img' }, item.render ? el('img', { src: svgUrl(item.render), alt: 'render', style: { opacity: 0.5 } }) : null, item.render ? null : STAGE_TEXT[item.stage] || '…');
  return el('div', { class: 'img' }, el('img', { src: svgUrl(svg), alt: showRender ? 'rendered image' : 'sketch' }),
    item.render ? el('button', { class: 'swap', onclick: () => { item.showRender = !item.showRender; renderRounds(); } }, showRender ? 'sketch' : 'render') : null);
}

function renderRounds() {
  $('#rounds').replaceChildren(...state.rounds.map((round, ri) => el('div', { class: 'round' },
    el('h4', {}, `Round ${state.rounds.length - ri} · ${round.mode === 'region' ? 'in region' : 'full canvas'} `,
      el('small', {}, round.keywords.join(', ')), round.status ? el('small', {}, ` — ${round.status}`) : null),
    el('div', { class: 'ideas' }, ...round.ideas.map((idea) => el('div', { class: 'idea' },
      imageBox(idea),
      el('h5', {}, idea.title),
      el('p', {}, idea.description),
      el('ul', {}, ...idea.spec.objects.map((o) => el('li', {}, el('b', {}, o.keyword), o.description ? ` — ${o.description}` : ''))),
      el('p', { class: 'spec' }, [idea.spec.style, idea.spec.background].filter(Boolean).join(' · ')),
      idea.layout ? layoutMini(idea.layout) : null,
      round.mode === 'region' && idea.stage === 'done' ? el('div', { class: 'actions' },
        el('button', { onclick: () => runVariations(round, idea), title: 'same idea, other candidate layouts' }, 'Variations')) : null,
      ...idea.variations.map((batch) => el('div', {},
        batch.status ? el('p', { class: 'muted' }, batch.status) : null,
        el('div', { class: 'variations' }, ...batch.items.map(imageBox)))),
    ))))));
}

// ---------------------------------------------------------------- render all
function renderAll() {
  renderReference();
  renderKeywords();
  renderCanvas();
  renderSuggestions();
  renderGenPanel();
  renderRounds();
  $('#btn-expand').disabled = !state.selectedKeywords.length;
}
renderPipeline();
renderAll();
