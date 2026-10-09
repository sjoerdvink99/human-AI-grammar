// System X — storyline co-creation. Names follow the design's identifiers (see README "Design → code").
import { SAMPLE_SCRIPT, validateScript, normalizeScript } from './shared/script.js';
import { computeLayout, translateGesture, addConstraint, applySketch, executeAction, HOLD } from './shared/layout.js';
import { renderSVG, geometry, pathD } from './render.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const GOALS = [
  ['fewer-crossings', 'Fewer crossings'],
  ['straighter', 'Straighter lines'],
  ['compact', 'More compact'],
  ['balanced', 'Balanced'],
];

const S = {
  mode: 'edit',
  story_script: null,
  // process 1
  initial_layout: null,
  user_layout: null, // v1 after constraints, v2 after a sketch modification
  user_layout_version: 0,
  undo: { edit: [], refine: [] },
  tool: 'gesture',
  region: null, // region: selection spatial
  sketched_path: null, // sketched_path: instruction spatial
  // process 2
  agent_trigger: 'balanced',
  steps: 4,
  running: false,
  stopRequested: false,
  candidate_layout: null,
  suggested_layouts: [], // [{layout, action, rationale, run, step, goal}]
  log: [],
  runCount: 0,
  preview: null,
  // process 3
  chosenIndex: null,
  chosen_layout: null,
  refined_layout: null,
  final_storyline: null,
};

// ---------- helpers ----------
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
const nameOf = (id) => S.story_script.characters.find((c) => c.id === id)?.name || id;
const range = (c) => (c.to - c.from === 1 ? `t${c.from}` : `t${c.from}–${c.to - 1}`);
function describe(c) {
  if (c.type === 'order') return `Keep ${nameOf(c.above)} above ${nameOf(c.below)} (${range(c)})`;
  if (c.type === 'straighten') return `Straighten ${nameOf(c.char)} (${range(c)})`;
  if (c.type === 'spacing') return `Session spacing ×${c.value}`;
  if (c.type === 'stop') return 'Stop';
  return JSON.stringify(c);
}
const metricsText = (m) => `${m.crossings} crossings · ${m.wiggles} wiggles · height ${m.height}`;

/** The layout shown in the main view for the current mode, and whether the human may edit it. */
function target() {
  if (S.mode === 'edit') {
    return {
      layout: S.user_layout || S.initial_layout,
      id: S.user_layout ? `user_layout_${S.user_layout_version}` : 'initial_layout_1',
      editable: true,
      set(l, kind) {
        S.undo.edit.push({ layout: S.user_layout, version: S.user_layout_version });
        S.user_layout = l;
        S.user_layout_version = kind === 'modify' ? 2 : Math.max(1, S.user_layout_version);
      },
    };
  }
  if (S.mode === 'agent') {
    const p = S.preview !== null ? S.suggested_layouts[S.preview] : null;
    return {
      layout: p ? p.layout : S.candidate_layout || S.user_layout || S.initial_layout,
      id: p ? `suggested_layouts_1[${S.preview + 1}]` : S.candidate_layout ? 'candidate_layout_1' : 'user_layout',
      editable: false,
    };
  }
  if (!S.chosen_layout) return { layout: null, editable: false };
  return {
    layout: S.final_storyline || S.refined_layout || S.chosen_layout,
    id: S.final_storyline ? 'final_storyline_1' : S.refined_layout ? 'refined_layout_1' : 'chosen_layout_1',
    editable: true,
    set(l, kind) {
      S.undo.refine.push({ refined: S.refined_layout, final: S.final_storyline });
      if (kind === 'modify') S.final_storyline = l;
      else { S.refined_layout = l; S.final_storyline = S.final_storyline ? l : null; }
    },
  };
}

// ---------- process 1 / 3: [tool execute] the story script into a layout ----------
function loadScript(raw) {
  let obj;
  try { obj = JSON.parse(raw); } catch (e) { $('#script-errors').textContent = 'Invalid JSON: ' + e.message; return; }
  const errs = validateScript(obj);
  if (errs.length) { $('#script-errors').textContent = errs.join('\n'); return; }
  $('#script-errors').textContent = '';
  S.story_script = normalizeScript(obj);
  localStorage.setItem('story_script', JSON.stringify(S.story_script));
  S.initial_layout = computeLayout(S.story_script, []); // [tool execute]
  Object.assign(S, {
    user_layout: null, user_layout_version: 0, undo: { edit: [], refine: [] }, region: null, sketched_path: null,
    candidate_layout: null, suggested_layouts: [], log: [], runCount: 0, preview: null,
    chosenIndex: null, chosen_layout: null, refined_layout: null, final_storyline: null,
  });
  $('#story-title').textContent = S.story_script.title;
  setMode('edit');
}

// [tool translate] + [tool execute]: gesture → layout_constraint → recomputed layout
function applyGesture(gesture) {
  const tg = target();
  if (!tg.editable || !tg.layout) return;
  const constraint = translateGesture(tg.layout, S.story_script, gesture); // [tool translate]
  if (!constraint) { toast('No change: drag a line past another line.'); return; }
  constraint.by = 'human';
  const next = computeLayout(S.story_script, addConstraint(tg.layout.constraints, constraint)); // [tool execute]
  next.sketches = tg.layout.sketches.map((s) => ({ ...s }));
  tg.set(next, 'constraint');
  $('#status').textContent = `Constraint added: ${describe(constraint)} → ${metricsText(next.metrics)}`;
  render();
}

function removeConstraint(i) {
  const tg = target();
  const cons = tg.layout.constraints.filter((_, k) => k !== i);
  const next = computeLayout(S.story_script, cons);
  next.sketches = tg.layout.sketches;
  tg.set(next, 'constraint');
  render();
}

function removeSketch(i) {
  const tg = target();
  tg.set({ ...tg.layout, sketches: tg.layout.sketches.filter((_, k) => k !== i) }, 'modify');
  render();
}

// [human modify]: bend the lines in region along the sketched path
function applySketchModify() {
  const tg = target();
  const next = applySketch(tg.layout, S.region, S.sketched_path);
  if (!next) { toast('The sketch must cross the region and the region must contain a line.'); return; }
  tg.set(next, 'modify');
  S.region = null; S.sketched_path = null;
  render();
}

function undo() {
  if (S.mode === 'edit') {
    const u = S.undo.edit.pop(); if (!u) return;
    S.user_layout = u.layout; S.user_layout_version = u.version;
  } else if (S.mode === 'refine') {
    const u = S.undo.refine.pop(); if (!u) return;
    S.refined_layout = u.refined; S.final_storyline = u.final;
  }
  render();
}

// ---------- process 2: agent loop ----------
async function runAgent() {
  if (S.running) return;
  const base = S.user_layout || S.initial_layout;
  S.running = true; S.stopRequested = false; S.preview = null;
  const run = ++S.runCount;
  const goal = S.agent_trigger; // agent_trigger: instruction categorical
  let layout = base;
  const history = [];
  S.log.push({ run, text: `Run ${run} started · goal: ${GOALS.find((g) => g[0] === goal)[1]}` });
  render();
  try {
    for (let step = 1; step <= S.steps && !S.stopRequested; step++) {
      setStatus(`<span class="spinner"></span>Run ${run}, step ${step}/${S.steps}: the agent is choosing a layout action…`);
      const res = await fetch('/api/select-action', { // [model select] → layout_action
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ script: S.story_script, layout: { ...layout, sketches: [] }, goal, history }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || res.statusText);
      if (out.action.type === 'stop') { S.log.push({ run, text: `Step ${step}: agent stopped — ${out.rationale}` }); break; }
      layout = executeAction(S.story_script, layout, { ...out.action, by: 'agent' }); // [tool execute]
      S.candidate_layout = layout;
      S.suggested_layouts.push({ layout, action: out.action, rationale: out.rationale, run, step, goal });
      history.push({ action: out.action, metrics: layout.metrics });
      S.log.push({ run, text: `Step ${step}: ${describe(out.action)} — ${out.rationale}` });
      render();
    }
    if (S.stopRequested) S.log.push({ run, text: 'Stopped by you.' });
    setStatus(`Run ${run} finished. ${S.suggested_layouts.length} suggestion(s) available — pick one in “3 · Refine & finish”.`);
  } catch (e) {
    S.log.push({ run, text: `Error: ${e.message}` });
    setStatus(`Agent error: ${esc(e.message)}`);
  } finally {
    S.running = false;
    render();
  }
}
function setStatus(html) { $('#status').innerHTML = html; }

// ---------- process 3: [human select] a suggestion ----------
function chooseSuggestion(i) {
  S.chosenIndex = i;
  S.chosen_layout = S.suggested_layouts[i].layout;
  S.refined_layout = null; S.final_storyline = null; S.undo.refine = [];
  S.region = null; S.sketched_path = null;
  render();
}

// ---------- rendering ----------
function setMode(m) {
  S.mode = m; S.tool = 'gesture'; S.region = null; S.sketched_path = null; S.preview = null;
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  render();
}

function thumbCard(layout, title, extra = '', attrs = '', cls = '') {
  return `<div class="thumbcard ${cls}" ${attrs}><div class="title">${title}</div>${renderSVG(layout, S.story_script, { thumb: true, width: 280 })}<div class="meta">${metricsText(layout.metrics)}${extra}</div></div>`;
}

function renderLeft() {
  const tg = target();
  const L = tg.layout;
  $('#cons-target').textContent = L ? `of ${tg.id}` : '';
  const editable = tg.editable && !S.running;
  $('#constraints').innerHTML = !L || !L.constraints.length ? '<li class="empty">None yet. Drag or double-click a line.</li>'
    : L.constraints.map((c, i) => `<li class="${c.by === 'agent' ? 'agent' : ''}"><span>${esc(describe(c))}${c.by === 'agent' ? '<span class="badge">agent</span>' : ''}</span>${editable ? `<button data-rm-c="${i}" title="Remove">✕</button>` : ''}</li>`).join('');
  $('#sketches').innerHTML = !L || !L.sketches.length ? '<li class="empty">None.</li>'
    : L.sketches.map((s, i) => `<li><span>Bend ${s.chars.map(nameOf).join(', ')} (t${s.region.x0.toFixed(1)}–${s.region.x1.toFixed(1)})</span>${editable ? `<button data-rm-s="${i}">✕</button>` : ''}</li>`).join('');
}

function renderToolbar() {
  const tg = target();
  const tb = $('#toolbar');
  const metrics = tg.layout ? `<span class="metrics"><span class="badge">${tg.id}</span> ${metricsText(tg.layout.metrics)}</span>` : '';
  if (!tg.editable) {
    tb.innerHTML = (S.mode === 'agent' ? `<span class="hint">Read-only view of the agent's layouts. Select a suggestion on the right to preview it${S.preview !== null ? ' · <button id="back-candidate">Show latest candidate</button>' : ''}.</span>` : '<span class="hint">Choose a suggested layout on the right to refine it.</span>') + metrics;
    return;
  }
  const hint = S.tool === 'gesture'
    ? 'Drag a line up/down to reorder · double-click a line to straighten · drag empty space up/down to compress/stretch'
    : !S.region ? 'Drag a rectangle to select a region' : !S.sketched_path ? 'Now sketch a path inside the region' : 'Apply the bend, or start over';
  tb.innerHTML = `
    <button data-tool="gesture" class="${S.tool === 'gesture' ? 'on' : ''}">✋ Edit gestures</button>
    <button data-tool="sketch" class="${S.tool === 'sketch' ? 'on' : ''}">✏️ Region &amp; sketch</button>
    ${S.tool === 'sketch' && S.region && S.sketched_path ? '<button id="apply-sketch" class="primary">Apply bend</button>' : ''}
    ${S.tool === 'sketch' && S.region ? '<button id="clear-sketch">Clear</button>' : ''}
    <button id="undo" ${(S.undo[S.mode] || []).length ? '' : 'disabled'}>↶ Undo</button>
    ${S.mode === 'refine' ? '<button id="export-svg">Export SVG</button><button id="export-json">Export JSON</button>' : ''}
    <span class="hint">${hint}</span>${metrics}`;
}

function renderRight() {
  const r = $('#right');
  if (!S.story_script) { r.innerHTML = ''; return; }
  if (S.mode === 'edit') {
    r.innerHTML = `<h2>Compare</h2>
      ${thumbCard(S.initial_layout, 'Initial layout <span class="badge">initial_layout_1</span>')}
      ${S.user_layout ? thumbCard(S.user_layout, `Your layout <span class="badge">user_layout_${S.user_layout_version}</span>`) : ''}
      <h2>How to edit</h2>
      <p>Drag a character line above or below another to add an <b>order</b> constraint over that scene. Double-click a line to <b>straighten</b> it. Drag on empty space to change <b>spacing</b>.</p>
      <p>Switch to <b>Region &amp; sketch</b> to select a region and sketch a path that the lines inside will bend along.</p>
      <button class="primary" data-goto="agent">Ask the AI for layouts →</button>`;
    return;
  }
  const gallery = S.suggested_layouts.length
    ? `<div class="gallery">${S.suggested_layouts.map((s, i) => thumbCard(s.layout, `#${i + 1} · run ${s.run}, step ${s.step}`,
        `<div>${esc(describe(s.action))}</div><div><i>${esc(s.rationale)}</i></div>`,
        `data-sugg="${i}"`, (S.mode === 'agent' ? S.preview : S.chosenIndex) === i ? 'sel' : '')).reverse().join('')}</div>`
    : '<p class="hint">No suggestions yet.</p>';
  if (S.mode === 'agent') {
    r.innerHTML = `<h2>Goal for the agent</h2>
      <div class="goals">${GOALS.map(([k, l]) => `<button data-goal="${k}" class="${S.agent_trigger === k ? 'on' : ''}" ${S.running ? 'disabled' : ''}>${l}</button>`).join('')}</div>
      <div class="row"><label>Steps <input id="steps" type="number" min="1" max="10" value="${S.steps}" style="width:50px" ${S.running ? 'disabled' : ''}></label>
      ${S.running ? '<button id="stop" class="danger">Stop</button>' : '<button id="run" class="primary">Run agent</button>'}</div>
      <h2>Agent log</h2><div class="log">${S.log.map((l) => `<div>${esc(l.text)}</div>`).join('') || '<div>Pick a goal and run the agent. Each step the model picks one layout action, which is executed into a new suggested layout.</div>'}</div>
      ${S.user_layout ? `<h2>Starting point</h2>${thumbCard(S.user_layout, `Your layout <span class="badge">user_layout_${S.user_layout_version}</span>`)}` : ''}
      <h2>Suggested layouts (${S.suggested_layouts.length})</h2>${gallery}
      ${S.suggested_layouts.length ? '<button class="primary" data-goto="refine">Choose one to refine →</button>' : ''}`;
    return;
  }
  r.innerHTML = `<h2>Pick a suggested layout</h2>${S.suggested_layouts.length ? gallery : '<p>Run the agent in “2 · AI co-creation” first.</p><button data-goto="agent">Go to AI co-creation</button>'}`;
}

function renderCanvas() {
  const tg = target();
  const c = $('#canvas');
  if (!tg.layout) { c.innerHTML = ''; return; }
  const width = Math.max(600, $('#canvas-wrap').clientWidth - 40);
  c.innerHTML = renderSVG(tg.layout, S.story_script, { width, interactive: tg.editable && S.tool === 'gesture' });
  const svg = c.querySelector('svg');
  const G = geometry(tg.layout, { width });
  drawOverlay(svg, G);
  if (tg.editable) attachInteraction(svg, G, tg.layout);
}

function drawOverlay(svg, G, extra = '') {
  const ov = svg.querySelector('.overlay');
  let h = '';
  if (S.region) h += `<rect class="region" x="${G.X(S.region.x0)}" y="${G.Y(S.region.y0)}" width="${(S.region.x1 - S.region.x0) * G.colW}" height="${(S.region.y1 - S.region.y0) * G.rowH}"/>`;
  if (S.sketched_path) h += `<path class="sketch" d="${pathD(G, S.sketched_path)}"/>`;
  ov.innerHTML = h + extra;
}

// [human specify] edit gestures, [human select] region, [human specify] sketched path — pointer handling on the canvas
function attachInteraction(svg, G, layout) {
  const pt = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const color = Object.fromEntries(S.story_script.characters.map((c) => [c.id, c.color]));
  let drag = null;
  let lastDown = null; // pointer capture retargets dblclick to the svg, so remember the line under the pointer
  const presentT = (char, x) => {
    const ys = layout.y[char];
    let t = Math.max(0, Math.min(layout.timeframes - 1, Math.floor(x)));
    if (ys[t] !== null) return t;
    for (let d = 1; d < layout.timeframes; d++) {
      if (t - d >= 0 && ys[t - d] !== null) return t - d;
      if (t + d < layout.timeframes && ys[t + d] !== null) return t + d;
    }
    return null;
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const [px, py] = pt(e);
    const [dx, dy] = G.toData(px, py);
    lastDown = { char: e.target.dataset?.char, x: dx };
    if (S.tool === 'gesture') {
      const ch = e.target.dataset?.char;
      if (ch) { const t = presentT(ch, dx); if (t !== null) drag = { kind: 'drag', char: ch, t, py }; }
      else drag = { kind: 'stretch', py };
    } else {
      const inRegion = S.region && !S.sketched_path && dx >= S.region.x0 && dx <= S.region.x1 && dy >= S.region.y0 && dy <= S.region.y1;
      if (inRegion) { drag = { kind: 'sketch' }; S.sketched_path = [[dx, dy]]; }
      else { drag = { kind: 'region', x: dx, y: dy }; S.region = null; S.sketched_path = null; }
    }
    if (drag) svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [px, py] = pt(e);
    const [dx, dy] = G.toData(px, py);
    if (drag.kind === 'drag') {
      drawOverlay(svg, G, `<line class="ghost" x1="${G.X(drag.t) - 10}" x2="${G.X(drag.t + HOLD) + 10}" y1="${py}" y2="${py}" stroke="${color[drag.char]}"/>`);
    } else if (drag.kind === 'stretch') {
      const f = Math.exp((py - drag.py) / 150);
      drawOverlay(svg, G, `<text x="${px + 10}" y="${py}" font-size="12" fill="#2a6fdb">spacing ×${f.toFixed(2)}</text>`);
    } else if (drag.kind === 'region') {
      S.region = { x0: Math.min(drag.x, dx), x1: Math.max(drag.x, dx), y0: Math.min(drag.y, dy), y1: Math.max(drag.y, dy) };
      drawOverlay(svg, G);
    } else if (drag.kind === 'sketch') {
      S.sketched_path.push([Math.min(S.region.x1, Math.max(S.region.x0, dx)), dy]);
      drawOverlay(svg, G);
    }
  });
  svg.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const [, py] = pt(e);
    const d = drag; drag = null;
    if (d.kind === 'drag') {
      if (Math.abs(py - d.py) < 6) return drawOverlay(svg, G);
      applyGesture({ kind: 'drag', char: d.char, t: d.t, targetY: G.toData(0, py)[1] });
    } else if (d.kind === 'stretch') {
      if (Math.abs(py - d.py) < 8) return drawOverlay(svg, G);
      applyGesture({ kind: 'stretch', factor: Math.exp((py - d.py) / 150) });
    } else if (d.kind === 'region') {
      if (!S.region || S.region.x1 - S.region.x0 < 0.1 || S.region.y1 - S.region.y0 < 0.3) S.region = null;
      render();
    } else if (d.kind === 'sketch') {
      if (S.sketched_path.length < 3) S.sketched_path = null;
      render();
    }
  });
  svg.addEventListener('dblclick', (e) => {
    const ch = lastDown?.char;
    if (!ch || S.tool !== 'gesture') return;
    const t = presentT(ch, lastDown.x);
    if (t !== null) applyGesture({ kind: 'dblclick', char: ch, t });
  });
}

function render() {
  if (!S.story_script) return;
  renderLeft();
  renderToolbar();
  renderRight();
  renderCanvas();
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, [data-sugg]');
  if (!b) return;
  if (b.dataset.mode) return setMode(b.dataset.mode);
  if (b.dataset.goto) return setMode(b.dataset.goto);
  if (b.dataset.tool) { S.tool = b.dataset.tool; S.region = null; S.sketched_path = null; return render(); }
  if (b.dataset.goal) { S.agent_trigger = b.dataset.goal; return render(); } // [human specify] agent_trigger
  if (b.dataset.rmC !== undefined) return removeConstraint(+b.dataset.rmC);
  if (b.dataset.rmS !== undefined) return removeSketch(+b.dataset.rmS);
  if (b.dataset.sugg !== undefined) {
    const i = +b.dataset.sugg;
    if (S.mode === 'agent') { S.preview = i; return render(); }
    return chooseSuggestion(i);
  }
  switch (b.id) {
    case 'apply-script': return loadScript($('#script-editor').value);
    case 'load-sample': $('#script-editor').value = JSON.stringify(SAMPLE_SCRIPT, null, 2); return loadScript($('#script-editor').value);
    case 'run': return runAgent();
    case 'stop': S.stopRequested = true; setStatus('<span class="spinner"></span>Stopping after the current step…'); return;
    case 'back-candidate': S.preview = null; return render();
    case 'apply-sketch': return applySketchModify();
    case 'clear-sketch': S.region = null; S.sketched_path = null; return render();
    case 'undo': return undo();
    case 'export-svg': return download('storyline.svg', renderSVG(target().layout, S.story_script, { width: 1000 }), 'image/svg+xml');
    case 'export-json': return download('final_storyline.json', JSON.stringify({ story_script: S.story_script, layout: target().layout }, null, 2), 'application/json');
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'steps') S.steps = Math.max(1, Math.min(10, +e.target.value || 4));
  if (e.target.id === 'upload' && e.target.files[0]) {
    e.target.files[0].text().then((t) => { $('#script-editor').value = t; loadScript(t); });
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && document.activeElement.tagName !== 'TEXTAREA') { e.preventDefault(); undo(); }
});
let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderCanvas, 150); });

const saved = localStorage.getItem('story_script');
$('#script-editor').value = saved || JSON.stringify(SAMPLE_SCRIPT, null, 2);
loadScript($('#script-editor').value);
