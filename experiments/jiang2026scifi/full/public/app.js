import {
  createCanvas, exampleCanvas, addBlock, updateBlock, removeBlock, updateLink, removeLink, RELATIONSHIP_TAGS,
} from './canvasModel.js';
import { CanvasView } from './canvas.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STORE = 'systemx.canvas.v1';

// ---------------- application state (named after the design's identifiers) ----------------
const state = {
  canvas: loadCanvas(),          // canvas_1 → canvas_2 → canvas_3 (version counter on the object)
  selection: null,               // UI selection {type: 'block'|'link', id}
  targetBlock: null,             // target_block_1 / target_block_2 (worldbuilding block id)
  targetStoryBlock: null,        // target_story_block_1 (storyline block id)
  tab: 'combination',
  meta: { elementCategories: [], consistencyTags: ['internal', 'temporal'], threshold: 5 },
  tropeDatabase: [],             // trope_database_1
  combination: { settings: { categories: [], requirements: '' }, rounds: [], running: false },
  transformation: { settings: { categories: [], requirements: '' }, rounds: [], running: false },
  storyline: { settings: { focus: ['internal', 'temporal'], requirements: '', count: 3 }, runs: [], running: false },
};

function loadCanvas() {
  try {
    const c = JSON.parse(localStorage.getItem(STORE));
    if (c && Array.isArray(c.blocks) && Array.isArray(c.links)) return c;
  } catch { /* ignore */ }
  return exampleCanvas();
}
const saveCanvas = () => localStorage.setItem(STORE, JSON.stringify(state.canvas));

// ---------------- API ----------------
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---------------- canvas view (process 1) ----------------
const view = new CanvasView({
  root: $('#canvas'),
  getCanvas: () => state.canvas,
  getSelection: () => state.selection,
  onSelect: select,
  onChange: canvasChanged,
  onLayout: saveCanvas,
  onError: toast,
});

function select(sel) {
  state.selection = sel;
  // [human select] on the canvas sets the generator targets.
  if (sel?.type === 'block') {
    const b = blockById(sel.id);
    if (b?.kind === 'world') state.targetBlock = b.id;
    if (b?.kind === 'story') state.targetStoryBlock = b.id;
    if (b && state.tab === 'storyline' && b.kind === 'world') switchTab('combination');
    if (b && state.tab !== 'storyline' && b.kind === 'story') switchTab('storyline');
  }
  view.render();
  renderInspector();
  renderPanels();
}

function canvasChanged() {
  saveCanvas();
  $('#canvas-version').textContent = state.canvas.version;
  view.render();
}

const blockById = (id) => state.canvas.blocks.find((b) => b.id === id);
const linkById = (id) => state.canvas.links.find((l) => l.id === id);

function addNewBlock(kind, props = {}) {
  const c = view.visibleCenter();
  const sameKind = state.canvas.blocks.filter((b) => b.kind === kind);
  const x = props.x ?? (sameKind.length ? Math.max(...sameKind.map((b) => b.x)) + 270 : Math.max(40, c.x));
  const y = props.y ?? (kind === 'world' ? 40 : 330);
  const b = addBlock(state.canvas, kind, { ...props, x, y });
  canvasChanged();
  select({ type: 'block', id: b.id });
  return b;
}

// ---------------- inspector: [human modify] on blocks and links ----------------
function renderInspector() {
  const el = $('#inspector');
  const sel = state.selection;
  if (!sel) {
    el.innerHTML = `<h3>Canvas</h3><p class="muted" style="margin:0;font-size:13px">Click a block to edit it. Drag the round bottom handle to link worldbuilding for internal consistency; drag a storyline block's square right handle to the next event for temporal consistency. Select a worldbuilding block for novelty generation, a storyline block for consistent storyline ideas.</p>`;
    return;
  }
  if (sel.type === 'block') {
    const b = blockById(sel.id);
    if (!b) { el.innerHTML = ''; return; }
    el.innerHTML = `
      <h3>${b.kind === 'world' ? 'Worldbuilding' : 'Storyline'} block</h3>
      <div class="field"><label>Title</label><input id="ins-title" value="${esc(b.title)}" /></div>
      <div class="field"><label>${b.kind === 'world' ? 'Idea' : 'Event'}</label><textarea id="ins-text" rows="3">${esc(b.text)}</textarea></div>
      <div class="field"><label>Element tags</label><div class="chips" id="ins-tags">
        ${state.meta.elementCategories.map((c) => `<button class="chip ${b.tags.includes(c) ? 'on' : ''}" data-tag="${c}">${c}</button>`).join('')}
      </div></div>
      <div class="row"><button class="btn small danger" id="ins-delete">Delete block</button></div>`;
    $('#ins-title').addEventListener('change', (e) => { updateBlock(state.canvas, b.id, { title: e.target.value }); canvasChanged(); renderPanels(); });
    $('#ins-text').addEventListener('change', (e) => { updateBlock(state.canvas, b.id, { text: e.target.value }); canvasChanged(); });
    $('#ins-title').addEventListener('input', (e) => { b.title = e.target.value; view.render(); });
    $('#ins-text').addEventListener('input', (e) => { b.text = e.target.value; view.render(); });
    $('#ins-tags').addEventListener('click', (e) => {
      const t = e.target.dataset.tag; if (!t) return;
      const tags = b.tags.includes(t) ? b.tags.filter((x) => x !== t) : [...b.tags, t];
      updateBlock(state.canvas, b.id, { tags }); canvasChanged(); renderInspector();
    });
    $('#ins-delete').addEventListener('click', deleteSelection);
    return;
  }
  const l = linkById(sel.id);
  if (!l) { el.innerHTML = ''; return; }
  const from = blockById(l.from), to = blockById(l.to);
  el.innerHTML = `
    <h3>${l.type === 'internal' ? 'Internal consistency link (vertical)' : 'Temporal consistency link (horizontal)'}</h3>
    <p style="margin:0 0 8px;font-size:13px">${esc(from?.title || 'Untitled')} ${l.type === 'temporal' ? '→' : '↕'} ${esc(to?.title || 'Untitled')}</p>
    <div class="field"><label>Relationship tag</label>
      <input id="ins-ltag" list="ltags" value="${esc(l.tag)}" placeholder="e.g. ${RELATIONSHIP_TAGS[l.type][0]}" />
      <datalist id="ltags">${RELATIONSHIP_TAGS[l.type].map((t) => `<option value="${t}">`).join('')}</datalist>
    </div>
    <div class="row"><button class="btn small danger" id="ins-delete">Delete link</button></div>`;
  $('#ins-ltag').addEventListener('change', (e) => { updateLink(state.canvas, l.id, { tag: e.target.value.trim() }); canvasChanged(); });
  $('#ins-delete').addEventListener('click', deleteSelection);
}

function deleteSelection() {
  const sel = state.selection;
  if (!sel) return;
  if (sel.type === 'block') removeBlock(state.canvas, sel.id); else removeLink(state.canvas, sel.id);
  if (state.targetBlock === sel.id) state.targetBlock = null;
  if (state.targetStoryBlock === sel.id) state.targetStoryBlock = null;
  state.selection = null;
  canvasChanged(); renderInspector(); renderPanels();
}

// ---------------- shared panel helpers ----------------
function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  for (const p of ['combination', 'transformation', 'storyline']) $(`#panel-${p}`).hidden = p !== tab;
  renderPanels();
}

function renderPanels() {
  renderCombination();
  renderTransformation();
  renderStoryline();
}

const stepsHtml = (steps) => `<ul class="steps">${steps.map((s) => `<li class="${s.status}">${esc(s.label)}</li>`).join('')}</ul>`;

function targetHtml(id, kind) {
  const b = id && blockById(id);
  if (!b) return `<div class="target empty">Select a ${kind === 'world' ? 'worldbuilding' : 'storyline'} block on the canvas.</div>`;
  return `<div class="target"><span class="muted">Target ${kind === 'world' ? 'worldbuilding' : 'storyline'} block</span><b>${esc(b.title || 'Untitled')}</b>${esc(b.text).slice(0, 160)}</div>`;
}

function settingsFormHtml(prefix, settings) {
  return `
    <div class="field"><label>Element categories (optional)</label><div class="chips" id="${prefix}-cats">
      ${state.meta.elementCategories.map((c) => `<button class="chip ${settings.categories.includes(c) ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}
    </div></div>
    <div class="field"><label>Requirements (optional)</label><textarea id="${prefix}-req" rows="2" placeholder="e.g. keep it low-tech; should create conflict over heat">${esc(settings.requirements)}</textarea></div>`;
}

function bindSettingsForm(prefix, settings, rerender) {
  $(`#${prefix}-cats`)?.addEventListener('click', (e) => {
    const c = e.target.dataset.cat; if (!c) return;
    settings.categories = settings.categories.includes(c) ? settings.categories.filter((x) => x !== c) : [...settings.categories, c];
    rerender();
  });
  $(`#${prefix}-req`)?.addEventListener('input', (e) => { settings.requirements = e.target.value; });
}

function inspirationCards(list, extraLabel, extraField, roundId, mode) {
  return list.map((it, i) => `
    <div class="card">
      <div class="card-head"><span class="card-title">${esc(it.title)}</span><span class="tag">${esc(it.category)}</span></div>
      <p>${esc(it.description)}</p>
      ${it[extraField] ? `<div class="meta">${extraLabel}: ${esc(it[extraField])}</div>` : ''}
      <div class="row" style="margin-top:6px"><button class="btn small" data-add="${mode}:${roundId}:${i}">Add to canvas</button></div>
    </div>`).join('');
}

function addInspirationToCanvas(it) {
  // Placed at the end of the worldbuilding row, so it never covers existing blocks.
  const world = state.canvas.blocks.filter((b) => b.kind === 'world');
  const b = addBlock(state.canvas, 'world', {
    title: it.title, text: it.description, tags: [it.category],
    x: world.length ? Math.max(...world.map((w) => w.x)) + 270 : 60, y: 40,
  });
  canvasChanged();
  toast(`Added “${it.title}” to the canvas`);
  return b;
}

function newRound(panel, extra) {
  const round = { id: panel.rounds.length + 1, steps: [], error: null, ...extra };
  panel.rounds.push(round);
  return round;
}

async function step(round, label, fn, rerender) {
  const s = { label, status: 'running' };
  round.steps.push(s);
  rerender();
  try {
    const r = await fn();
    s.status = 'done';
    return r;
  } catch (e) {
    s.status = 'failed';
    throw e;
  } finally { rerender(); }
}

// ---------------- Process 2: Generate Novel Ideas by Combination ----------------
async function runCombination({ seedTropeId, additiveTropeId } = {}) {
  const P = state.combination;
  const block = blockById(state.targetBlock);
  if (!block) return toast('Select a worldbuilding block first');
  if (P.running) return;
  P.running = true;
  const settings = structuredClone(P.settings);          // combination_settings_1
  const round = newRound(P, { blockId: block.id, blockTitle: block.title, settings });
  const re = renderCombination;
  try {
    // [tool match] ×2: seed trope, then moderately similar additive trope
    const m = await step(round, 'tool match: seed trope + moderately similar additive trope', () =>
      api('/api/combination/match', { block, settings, seedTropeId }), re);
    round.seedTrope = m.seedTrope;                         // seed_trope_1
    const prev = P.rounds.at(-2);
    round.alternatives = m.alternatives.length ? m.alternatives
      : [prev?.seedTrope, ...(prev?.alternatives || [])].filter((t) => t && t.id !== m.seedTrope.id);
    round.candidates = m.candidates;
    round.additiveTrope = (additiveTropeId && m.candidates.find((c) => c.id === additiveTropeId)) || m.additiveTrope; // additive_trope_1
    // [model_1 extract]
    round.tropeAttributes = await step(round, 'model_1 extract: key attributes of both tropes', () =>
      api('/api/combination/extract', { seedTropeId: round.seedTrope.id, additiveTropeId: round.additiveTrope.id, settings }), re);
    // [model_1 generate]~
    round.inspirations = await step(round, 'model_1 generate: combination inspirations', () =>
      api('/api/combination/generate', { tropeAttributes: round.tropeAttributes, settings }), re);
  } catch (e) {
    round.error = e.message;
  } finally {
    P.running = false;
    re();
  }
}

function tropeOptions(list, selectedId, current) {
  const all = [current, ...list.filter((t) => t.id !== current.id)];
  return all.map((t) => `<option value="${t.id}" ${t.id === selectedId ? 'selected' : ''}>${esc(t.name)} (${t.category}, sim ${t.similarity ?? '–'})</option>`).join('');
}

function renderCombination() {
  const P = state.combination;
  const el = $('#panel-combination');
  const rounds = P.rounds;
  const last = rounds.at(-1);
  el.innerHTML = `
    <h3>Novelty generator · combination</h3>
    ${targetHtml(state.targetBlock, 'world')}
    ${settingsFormHtml('comb', P.settings)}
    <div class="row"><button class="btn primary" id="comb-run" ${P.running || !blockById(state.targetBlock) ? 'disabled' : ''}>${rounds.length ? 'Regenerate' : 'Generate inspirations'}</button>
    ${P.running ? '<span class="muted">working…</span>' : ''}</div>
    ${rounds.slice().reverse().map((r) => combinationRoundHtml(r, r === last)).join('')}`;
  bindSettingsForm('comb', P.settings, renderCombination);
  $('#comb-run')?.addEventListener('click', () => runCombination());
  el.querySelectorAll('select[data-seed]').forEach((s) => s.addEventListener('change', (e) => runCombination({ seedTropeId: e.target.value })));
  el.querySelectorAll('select[data-additive]').forEach((s) => s.addEventListener('change', (e) =>
    runCombination({ seedTropeId: last.seedTrope.id, additiveTropeId: e.target.value })));
  bindAddButtons(el);
}

function combinationRoundHtml(r, isLast) {
  const body = `
    ${stepsHtml(r.steps)}
    ${r.error ? `<div class="error">${esc(r.error)}</div>` : ''}
    ${r.seedTrope ? `
      <div class="card trope-card"><div class="meta">Seed trope · similarity ${r.seedTrope.similarity ?? '–'}</div>
        <div class="card-title">${esc(r.seedTrope.name)}</div><p>${esc(r.seedTrope.description)}</p>
        ${isLast && r.alternatives?.length ? `<label class="meta">Change seed idea</label><select data-seed ${state.combination.running ? 'disabled' : ''}>${tropeOptions(r.alternatives, r.seedTrope.id, r.seedTrope)}</select>` : ''}
        ${r.tropeAttributes ? `<ul class="attrs">${r.tropeAttributes.seed.attributes.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      </div>` : ''}
    ${r.additiveTrope ? `
      <div class="card trope-card"><div class="meta">Additive trope · similarity to seed ${r.additiveTrope.similarity}</div>
        <div class="card-title">${esc(r.additiveTrope.name)}</div><p>${esc(r.additiveTrope.description)}</p>
        ${isLast ? `<label class="meta">Choose another additive trope</label><select data-additive ${state.combination.running ? 'disabled' : ''}>${tropeOptions(r.candidates, r.additiveTrope.id, r.additiveTrope)}</select>` : ''}
        ${r.tropeAttributes ? `<ul class="attrs">${r.tropeAttributes.additive.attributes.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      </div>` : ''}
    ${r.inspirations ? `<h3 style="margin-top:12px">Inspirations</h3>${inspirationCards(r.inspirations, 'Combines', 'combines', r.id, 'comb')}` : ''}`;
  const label = `Round ${r.id}: ${esc(r.blockTitle || 'Untitled')}${r.seedTrope ? ` · ${esc(r.seedTrope.name)} × ${esc(r.additiveTrope?.name || '…')}` : ''}`;
  return `<details class="round" ${isLast ? 'open' : ''}><summary>${label}</summary>${body}</details>`;
}

function bindAddButtons(el) {
  el.querySelectorAll('[data-add]').forEach((btn) => btn.addEventListener('click', () => {
    const [mode, rid, i] = btn.dataset.add.split(':');
    const P = mode === 'comb' ? state.combination : state.transformation;
    const r = P.rounds.find((x) => String(x.id) === rid);
    addInspirationToCanvas(r.inspirations[Number(i)], r.blockId);
  }));
}

// ---------------- Process 3: Generate Novel Ideas by Transformation ----------------
async function runTransformation({ seedTropeId } = {}) {
  const P = state.transformation;
  const block = blockById(state.targetBlock);
  if (!block) return toast('Select a worldbuilding block first');
  if (P.running) return;
  P.running = true;
  const settings = structuredClone(P.settings);          // transformation_settings_1
  const round = newRound(P, { blockId: block.id, blockTitle: block.title, settings });
  const re = renderTransformation;
  try {
    // [tool match]
    const m = await step(round, 'tool match: seed trope', () => api('/api/transformation/match', { block }), re);
    const ranked = [m.seedTrope, ...m.alternatives];
    round.seedTrope = (seedTropeId && (ranked.find((t) => t.id === seedTropeId) || state.tropeDatabase.find((t) => t.id === seedTropeId))) || m.seedTrope; // seed_trope_2
    round.alternatives = ranked;
    // [model_1 extract]
    const c = await step(round, 'model_1 extract: implicit constraints', () =>
      api('/api/transformation/extract', { seedTropeId: round.seedTrope.id, settings }), re);
    round.implicitConstraints = c.implicitConstraints;      // implicit_constraints_1*
    // [model_1 expand]~
    const x = await step(round, 'model_1 expand: break or extend constraints', () =>
      api('/api/transformation/expand', { implicitConstraints: round.implicitConstraints, settings }), re);
    round.constraintChanges = x.constraintChanges;          // constraint_changes_1*
    // [model_1 generate]~
    round.inspirations = await step(round, 'model_1 generate: transformation inspirations', () =>
      api('/api/transformation/generate', { constraintChanges: round.constraintChanges, settings }), re);
  } catch (e) {
    round.error = e.message;
  } finally {
    P.running = false;
    re();
  }
}

function renderTransformation() {
  const P = state.transformation;
  const el = $('#panel-transformation');
  const last = P.rounds.at(-1);
  el.innerHTML = `
    <h3>Novelty generator · transformation</h3>
    ${targetHtml(state.targetBlock, 'world')}
    ${settingsFormHtml('trans', P.settings)}
    <div class="row"><button class="btn primary" id="trans-run" ${P.running || !blockById(state.targetBlock) ? 'disabled' : ''}>${P.rounds.length ? 'Regenerate' : 'Generate inspirations'}</button>
    ${P.running ? '<span class="muted">working…</span>' : ''}</div>
    ${P.rounds.slice().reverse().map((r) => `
      <details class="round" ${r === last ? 'open' : ''}><summary>Round ${r.id}: ${esc(r.blockTitle || 'Untitled')}${r.seedTrope ? ` · ${esc(r.seedTrope.name)}` : ''}</summary>
        ${stepsHtml(r.steps)}
        ${r.error ? `<div class="error">${esc(r.error)}</div>` : ''}
        ${r.seedTrope ? `<div class="card trope-card"><div class="meta">Seed trope · similarity ${r.seedTrope.similarity ?? '–'}</div>
          <div class="card-title">${esc(r.seedTrope.name)}</div><p>${esc(r.seedTrope.description)}</p>
          ${r === last ? `<label class="meta">Change seed idea</label><select data-tseed ${P.running ? 'disabled' : ''}>${tropeOptions(r.alternatives, r.seedTrope.id, r.seedTrope)}</select>` : ''}</div>` : ''}
        ${r.implicitConstraints ? `<div class="card"><div class="meta">Implicit constraints</div><ol class="sublist">${r.implicitConstraints.map((c) => `<li>${esc(c)}</li>`).join('')}</ol></div>` : ''}
        ${r.constraintChanges ? `<div class="card"><div class="meta">Constraint changes</div><ol class="sublist">${r.constraintChanges.map((c) => `<li>${esc(c)}</li>`).join('')}</ol></div>` : ''}
        ${r.inspirations ? `<h3 style="margin-top:12px">Inspirations</h3>${inspirationCards(r.inspirations, 'Builds on', 'change', r.id, 'trans')}` : ''}
      </details>`).join('')}`;
  bindSettingsForm('trans', P.settings, renderTransformation);
  $('#trans-run')?.addEventListener('click', () => runTransformation());
  el.querySelector('select[data-tseed]')?.addEventListener('change', (e) => runTransformation({ seedTropeId: e.target.value }));
  bindAddButtons(el);
}

// ---------------- Process 4: Generate Consistent Storyline Ideas ----------------
async function runStoryline() {
  const P = state.storyline;
  const block = blockById(state.targetStoryBlock);
  if (!block) return toast('Select a storyline block first');
  if (P.running) return;
  P.running = true;
  const settings = structuredClone(P.settings);           // storyline_settings_1
  const run = { id: P.runs.length + 1, blockId: block.id, blockTitle: block.title, settings, steps: [], rounds: [], status: '', error: null };
  P.runs.push(run);
  const re = renderStoryline;
  try {
    // [tool extract] canvas_3 + target_story_block_1 → consistency_frame_1
    run.frame = await step(run, 'tool extract: consistency frame from canvas', () =>
      api('/api/storyline/frame', { canvas: state.canvas, targetId: block.id }), re);
    // [model_1 generate]~ → [model_2 evaluate]~ → [tool execute] loop, streamed
    await step(run, `model_1 generate → model_2 evaluate → regenerate below ${state.meta.threshold}`, async () => {
      const res = await fetch('/api/storyline/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame: run.frame, settings }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const ev = JSON.parse(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
          if (ev.type === 'status') run.status = ev.message;
          if (ev.type === 'round') run.rounds.push({ round: ev.round, candidates: ev.candidates });
          if (ev.type === 'done') run.result = ev.result;
          if (ev.type === 'error') throw new Error(ev.message);
          re();
        }
      }
      if (!run.result) throw new Error('generation stopped before finishing');
    }, re);
  } catch (e) {
    run.error = e.message;
  } finally {
    run.status = '';
    P.running = false;
    re();
  }
}

function scoreRow(label, score, just) {
  const low = score < state.meta.threshold;
  return `<span>${label}</span><div class="bar ${low ? 'low' : ''}"><i style="width:${((score - 1) / 6) * 100}%"></i></div><b>${score}</b>
    <span></span><div class="just" style="grid-column: span 2">${esc(just)}</div>`;
}

function candidateHtml(c, runId, idx, actions) {
  const a = c.assessment;
  return `<div class="card">
    <div class="card-head"><span class="card-title">${esc(c.title)}</span><span class="badge ${c.passed ? 'pass' : 'fail'}">${c.passed ? 'consistent' : 'regenerated'}</span></div>
    <p>${esc(c.text)}</p>
    <div class="scores">${scoreRow('Internal', a.internal, a.internalJustification)}${scoreRow('Temporal', a.temporal, a.temporalJustification)}</div>
    ${actions ? `<div class="row"><button class="btn small" data-use="${runId}:${idx}">Use in block</button><button class="btn small" data-insert="${runId}:${idx}">Add as new block</button></div>` : ''}
  </div>`;
}

function frameHtml(f) {
  const li = (b) => `<li><b>${esc(b.title || 'Untitled')}</b>${b.relation ? ` <span class="muted">(${esc(b.relation)})</span>` : ''}</li>`;
  return `<details class="card frame"><summary class="meta">Consistency frame: ${f.worldbuilding.length} worldbuilding · ${f.preceding.length} before · ${f.following.length} after</summary>
    <h4>Worldbuilding (internal)</h4><ul>${f.worldbuilding.map(li).join('') || '<li class="muted">none linked</li>'}</ul>
    <h4>Preceding events</h4><ul>${f.preceding.map(li).join('') || '<li class="muted">none</li>'}</ul>
    <h4>Following events</h4><ul>${f.following.map(li).join('') || '<li class="muted">none</li>'}</ul></details>`;
}

function renderStoryline() {
  const P = state.storyline;
  const el = $('#panel-storyline');
  const last = P.runs.at(-1);
  el.innerHTML = `
    <h3>Consistency generator</h3>
    ${targetHtml(state.targetStoryBlock, 'story')}
    <div class="field"><label>Consistency tags (scored, must reach ${state.meta.threshold}/7)</label><div class="chips" id="story-focus">
      ${state.meta.consistencyTags.map((t) => `<button class="chip ${P.settings.focus.includes(t) ? 'on' : ''}" data-focus="${t}">${t}</button>`).join('')}
    </div></div>
    <div class="field"><label>Additional requirements (optional)</label><textarea id="story-req" rows="2" placeholder="e.g. Mira should discover something about the Drifters">${esc(P.settings.requirements)}</textarea></div>
    <div class="field"><label>Number of suggestions</label><select id="story-count">${[1, 2, 3, 4, 5].map((n) => `<option ${n === P.settings.count ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="row"><button class="btn primary" id="story-run" ${P.running || !blockById(state.targetStoryBlock) ? 'disabled' : ''}>${P.runs.length ? 'Generate again' : 'Generate storyline ideas'}</button></div>
    ${P.runs.slice().reverse().map((r) => `
      <details class="round" ${r === last ? 'open' : ''}><summary>Run ${r.id}: ${esc(r.blockTitle || 'Untitled')}</summary>
        ${stepsHtml(r.steps)}
        ${r.status ? `<div class="meta">${esc(r.status)}</div>` : ''}
        ${r.error ? `<div class="error">${esc(r.error)}</div>` : ''}
        ${r.frame ? frameHtml(r.frame) : ''}
        ${r.result ? `<h3 style="margin-top:12px">Suggestions</h3>
          ${r.result.exhausted ? `<div class="error">Only ${r.result.accepted.length} of ${r.result.settings.count} suggestions reached the threshold after ${r.rounds.length} rounds.</div>` : ''}
          ${r.result.accepted.map((c, i) => candidateHtml(c, r.id, i, true)).join('')}` : ''}
        ${r.rounds.some((x) => x.candidates.some((c) => !c.passed)) ? `<details class="round"><summary>Regenerated (below ${state.meta.threshold})</summary>
          ${r.rounds.map((x) => x.candidates.filter((c) => !c.passed).map((c) => `<div class="meta">Round ${x.round}</div>${candidateHtml(c, r.id, -1, false)}`).join('')).join('')}</details>` : ''}
        ${!r.result && r.rounds.length ? r.rounds.flatMap((x) => x.candidates).map((c) => candidateHtml(c, r.id, -1, false)).join('') : ''}
      </details>`).join('')}`;
  $('#story-focus').addEventListener('click', (e) => {
    const t = e.target.dataset.focus; if (!t) return;
    const next = P.settings.focus.includes(t) ? P.settings.focus.filter((x) => x !== t) : [...P.settings.focus, t];
    if (next.length) P.settings.focus = next;
    renderStoryline();
  });
  $('#story-req').addEventListener('input', (e) => { P.settings.requirements = e.target.value; });
  $('#story-count').addEventListener('change', (e) => { P.settings.count = Number(e.target.value); });
  $('#story-run')?.addEventListener('click', runStoryline);
  const pick = (attr) => (btn) => {
    const [rid, i] = btn.dataset[attr].split(':');
    const r = P.runs.find((x) => String(x.id) === rid);
    return { r, c: r.result.accepted[Number(i)] };
  };
  el.querySelectorAll('[data-use]').forEach((btn) => btn.addEventListener('click', () => {
    const { r, c } = pick('use')(btn);
    const b = blockById(r.blockId);
    if (!b) return toast('That block no longer exists');
    updateBlock(state.canvas, b.id, { title: b.title || c.title, text: c.text });
    canvasChanged(); renderInspector(); renderStoryline();
    toast('Block updated');
  }));
  el.querySelectorAll('[data-insert]').forEach((btn) => btn.addEventListener('click', () => {
    const { r, c } = pick('insert')(btn);
    const b = blockById(r.blockId);
    addBlock(state.canvas, 'story', { title: c.title, text: c.text, x: (b?.x ?? 60) + 20, y: (b?.y ?? 330) + 160 });
    canvasChanged();
    toast(`Added “${c.title}” below the block — link it into the timeline`);
  }));
}

// ---------------- trope database view ----------------
function renderTropeTable(filter = '') {
  const f = filter.toLowerCase();
  $('#trope-table tbody').innerHTML = state.tropeDatabase
    .filter((t) => !f || `${t.name} ${t.category} ${t.description}`.toLowerCase().includes(f))
    .map((t) => `<tr><td>${esc(t.name)}</td><td>${esc(t.category)}</td><td>${esc(t.description)}</td></tr>`).join('');
}

// ---------------- misc UI ----------------
let toastTimer;
function toast(msg) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#161a26;color:#fff;padding:8px 14px;border-radius:8px;font-size:13px;z-index:10;transition:opacity .3s';
    document.body.appendChild(el);
  }
  el.textContent = msg; el.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = 0; }, 2600);
}

function bindTopbar() {
  $('#add-world').addEventListener('click', () => addNewBlock('world', { title: 'New world element' }));
  $('#add-story').addEventListener('click', () => addNewBlock('story', { title: 'New event' }));
  $('#open-tropes').addEventListener('click', () => { renderTropeTable(); $('#tropes-dialog').showModal(); });
  $('#close-tropes').addEventListener('click', () => $('#tropes-dialog').close());
  $('#trope-filter').addEventListener('input', (e) => renderTropeTable(e.target.value));
  $('#load-example').addEventListener('click', () => { if (confirm('Replace the canvas with the example?')) resetCanvas(exampleCanvas()); });
  $('#new-canvas').addEventListener('click', () => { if (confirm('Start a new, empty canvas?')) resetCanvas(createCanvas()); });
  $('#export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state.canvas, null, 2)], { type: 'application/json' }));
    a.download = 'canvas.json'; a.click();
  });
  $('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const c = JSON.parse(await file.text());
      if (!Array.isArray(c.blocks) || !Array.isArray(c.links)) throw new Error('not a canvas file');
      resetCanvas(c);
    } catch (err) { toast(`Import failed: ${err.message}`); }
    e.target.value = '';
  });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.target.closest('input, textarea, select') && state.selection) {
      e.preventDefault(); deleteSelection();
    }
  });
  window.addEventListener('resize', () => view.render());
}

function resetCanvas(c) {
  state.canvas = c; state.selection = null; state.targetBlock = null; state.targetStoryBlock = null;
  canvasChanged(); renderInspector(); renderPanels();
}

async function init() {
  bindTopbar();
  view.render();
  requestAnimationFrame(() => view.render()); // re-draw links once block heights are known
  $('#canvas-version').textContent = state.canvas.version;
  renderInspector();
  renderPanels();
  try {
    const [meta, tropes] = await Promise.all([api('/api/meta'), api('/api/tropes')]);
    state.meta = meta; state.tropeDatabase = tropes;
  } catch (e) { toast(`Could not reach the server: ${e.message}`); }
  renderInspector();
  renderPanels();
}

init();
