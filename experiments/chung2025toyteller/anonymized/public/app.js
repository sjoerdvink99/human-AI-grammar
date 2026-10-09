// Plan Studio client. Identifiers in comments (r1, r8 …) and process numbers (P1 … P11) refer to design.json.
import { planToSvg, planBounds } from './shared/plan-svg.js';

const $ = (id) => document.getElementById(id);
let META = { features: {}, typologies: [], targets: {} };

// ---------- application state (one entry per design identifier, earlier versions kept) ----------
const S = {
  counters: {},
  briefs: [],          // r1 versions [{id, brief}]
  briefIdx: 0,
  briefProposal: null, // r1_2 awaiting human review
  mood: [],            // r2*
  footprint: [],       // r3 (sketch in progress or closed)
  footprintClosed: false,
  footprintFor: 'brief', // which process the sketch serves: 'brief' (P3) or 'program' (P7)
  analysis: null,      // {featuresId, features, typologyId, typology, reason, targets, compare}
  plans: [],           // r8 / r17 / r18 versions
  planIdx: -1,
  descriptions: [],    // r11 / r19 versions [{id, planId, text, source}]
  descIdx: -1,
  idea: '',            // r12
  programPrompt: null, // r13
  program: null,       // r14 {id, text}
  programFeatures: null, // r15
  matches: [],         // r16*
  programComposite: null, // {features: r4_2, typology: r5_2}
  mode: 'draw',
};
const nextId = (base) => `${base}_${(S.counters[base] = (S.counters[base] || 0) + 1)}`;
const brief = () => S.briefs[S.briefIdx]?.brief;
const plan = () => S.plans[S.planIdx];
const desc = () => S.descriptions[S.descIdx];
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------- server calls ----------
async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'error-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 7000);
}

let busy = false;
async function withBusy(btn, fn) {
  if (busy) return toast('Another step is still running.');
  busy = true;
  btn?.classList.add('busy');
  document.querySelectorAll('button[data-ai], button').forEach((b) => { if (b !== btn && b.textContent.includes('✨')) b.dataset.wasDisabled = b.disabled, b.disabled = true; });
  try { await fn(); } catch (e) { console.error(e); toast(e.message); } finally {
    busy = false;
    draft = null;
    btn?.classList.remove('busy');
    document.querySelectorAll('button').forEach((b) => { if ('wasDisabled' in b.dataset) { b.disabled = b.dataset.wasDisabled === 'true'; delete b.dataset.wasDisabled; } });
    renderAll();
  }
}

// ---------- pipeline log ----------
function pipelineStart(title) {
  $('pipeline').innerHTML = `<li class="muted"><b>${title}</b></li>`;
}
async function step(op, out, fn) {
  const li = document.createElement('li');
  li.innerHTML = `<span class="op">${op}</span> → <b>${out}</b> <span class="run">running…</span>`;
  $('pipeline').appendChild(li);
  const t0 = performance.now();
  try {
    const r = await fn();
    li.querySelector('.run').outerHTML = `<span class="ok">✓ ${((performance.now() - t0) / 1000).toFixed(1)}s</span>`;
    return r;
  } catch (e) {
    li.querySelector('.run').outerHTML = `<span class="err">✗ ${e.message}</span>`;
    throw e;
  }
}

// ---------- r1 brief form ----------
const DEFAULT_BRIEF = { title: 'Garden house', occupants: 3, siteWidth: 20, siteDepth: 14, rooms: ['living', 'kitchen', 'bedroom 1', 'bedroom 2', 'bathroom'], style: 'warm minimal, timber', budget: 'moderate', notes: '' };

function writeBriefForm(b) {
  const f = $('briefForm');
  for (const [k, v] of Object.entries(b)) if (f.elements[k]) f.elements[k].value = Array.isArray(v) ? v.join(', ') : v;
}
function readBriefForm() {
  const f = $('briefForm');
  return {
    title: f.elements.title.value, occupants: Number(f.elements.occupants.value), style: f.elements.style.value,
    siteWidth: Number(f.elements.siteWidth.value), siteDepth: Number(f.elements.siteDepth.value),
    rooms: f.elements.rooms.value.split(',').map((s) => s.trim()).filter(Boolean),
    budget: f.elements.budget.value, notes: f.elements.notes.value,
  };
}
$('briefForm').addEventListener('input', () => { S.briefs[S.briefIdx].brief = readBriefForm(); renderCanvas(); });

// P1 [model_6 expand]~ r1_1 → r1_2, reviewed by the human before it replaces r1
async function runExpandBrief(btn) {
  await withBusy(btn, async () => {
    pipelineStart('P1 · expand brief');
    const { brief: expanded } = await step('[model_6 expand]~', 'r1 (proposed)', () => api('/api/model6/expand-brief', { brief: brief() }));
    S.briefProposal = expanded;
  });
}
function renderBriefProposal() {
  const box = $('briefProposal');
  if (!S.briefProposal) { box.hidden = true; return; }
  const cur = brief();
  const fmt = (v) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));
  const rows = Object.keys(S.briefProposal).map((k) => {
    const changed = fmt(cur[k]) !== fmt(S.briefProposal[k]);
    return `<tr class="${changed ? 'changed' : ''}"><td><b>${k}</b></td><td>${escapeHtml(fmt(S.briefProposal[k]))}</td></tr>`;
  }).join('');
  box.hidden = false;
  box.innerHTML = `<b>Expanded brief (proposal)</b> — changed fields highlighted<table>${rows}</table>
    <div class="actions"><button id="acceptBrief">Accept as new version</button><button id="retryBrief" class="ghost">Regenerate ✨</button><button id="discardBrief" class="ghost">Discard</button></div>`;
  $('acceptBrief').onclick = () => {
    S.briefs.push({ id: nextId('r1'), brief: S.briefProposal });
    S.briefIdx = S.briefs.length - 1;
    S.briefProposal = null;
    writeBriefForm(brief());
    renderAll();
  };
  $('discardBrief').onclick = () => { S.briefProposal = null; renderAll(); };
  $('retryBrief').onclick = (e) => runExpandBrief(e.target);
}

// P2 [model_7 generate]~ r1 → r2*
async function runMoodBoard(btn) {
  await withBusy(btn, async () => {
    pipelineStart('P2 · mood board');
    const { images } = await step('[model_7 generate]~', 'r2*', () => api('/api/model7/mood-images', { brief: brief() }));
    S.mood = images;
  });
}
function renderMood() {
  $('moodCard').hidden = !S.mood.length;
  $('moodGallery').innerHTML = S.mood.map((im) => `<figure><img alt="${escapeHtml(im.title)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(im.svg)}"><figcaption>${escapeHtml(im.title)}</figcaption></figure>`).join('');
}

// ---------- P3 plan from brief + sketch ----------
async function runPlanFromBrief(btn) {
  if (!S.footprintClosed) return toast('Draw and close a footprint first (click the first point to close).');
  await withBusy(btn, async () => {
    pipelineStart('P3 · plan from brief + sketch');
    const b = brief();
    const footprint = clone(S.footprint);
    const r4 = nextId('r4');
    const { features } = await step('[model_1 extract]', r4, () => api('/api/model1/extract', { footprint, brief: b }));
    S.analysis = { featuresId: r4, features };
    const r5 = nextId('r5');
    const t = await step('[model_2 assign]', r5, () => api('/api/model2/assign', { footprint, features, brief: b }));
    S.analysis = { ...S.analysis, typologyId: r5, typology: t.typology, reason: t.reason };
    renderAnalysis();
    const { rooms } = await step('[model_3 generate]', nextId('r6'), () => api('/api/model3/rooms', { brief: b, footprint, features, typology: t.typology }));
    showDraft({ footprint, rooms, items: [] });
    const { items } = await step('[model_4 generate]', nextId('r7'), () => api('/api/model4/furnish', { brief: b, footprint, rooms, features, typology: t.typology }));
    const id = nextId('r8');
    const { plan: p } = await step('[tool compose]', id, () => api('/api/tool/compose-plan', { footprint, rooms, items, id, source: 'brief + sketch (P3)' }));
    addPlan(p);
  });
}

// ---------- P4 / P10 describe the current plan ----------
async function runDescribe(btn, { regenerate = false } = {}) {
  const p = plan();
  if (!p) return toast('Create a plan first.');
  await withBusy(btn, async () => {
    if (regenerate) { // P10 [human modify]: the human discards r11
      S.descIdx = -1;
      renderDescription();
    }
    pipelineStart(regenerate ? 'P10 · discard & regenerate description' : 'P4 · describe plan');
    const b = regenerate ? undefined : brief(); // P10's state carries no r1
    const r4 = nextId('r4');
    const { features } = await step('[model_1 extract]', r4, () => api('/api/model1/extract', { plan: p, brief: b }));
    S.analysis = { featuresId: r4, features };
    const r5 = nextId('r5');
    const t = await step('[model_2 assign]', r5, () => api('/api/model2/assign', { plan: p, features, brief: b }));
    const { targets } = await step('[tool translate]', nextId('r9'), () => api('/api/tool/translate', { typology: t.typology }));
    S.analysis = { ...S.analysis, typologyId: r5, typology: t.typology, reason: t.reason, targets };
    renderAnalysis();
    const { prompt } = await step('[tool compose]', nextId('r10'), () => api('/api/tool/compose-describe', { plan: p, typology: t.typology, targets, brief: b }));
    const id = nextId(regenerate ? 'r19' : 'r11');
    const { description } = await step('[model_6 generate]~', id, () => api('/api/model6/describe', { prompt }));
    S.descriptions.push({ id, planId: p.id, text: description, source: regenerate ? 'regenerated (P10)' : 'generated (P4)' });
    S.descIdx = S.descriptions.length - 1;
  });
}

// P8 [human modify] r11_1 → r11_2 : direct editing of the description text
$('description').addEventListener('change', () => {
  const d = desc();
  const text = $('description').value;
  if (!d || text === d.text) return;
  const base = d.id.split('_')[0];
  S.descriptions.push({ id: nextId(base), planId: d.planId, text, source: 'edited (P8)' });
  S.descIdx = S.descriptions.length - 1;
  renderDescription();
});
$('descHistory').addEventListener('change', (e) => { S.descIdx = Number(e.target.value); renderDescription(); });

// P11 [tool execute] r8 + r11 → r20
async function runExport(btn) {
  const p = plan(), d = desc();
  if (!p || !d) return toast('Need a plan and a description.');
  await withBusy(btn, async () => {
    pipelineStart('P11 · export report');
    const { html } = await step('[tool execute]', nextId('r20'), () => api('/api/tool/execute-report', { plan: p, description: $('description').value, title: brief()?.title }));
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${(brief()?.title || 'plan').replace(/\W+/g, '-').toLowerCase()}-report.html`;
    a.click();
    window.open(url, '_blank');
  });
}

// ---------- P5 idea → program ----------
async function runWriteProgram(btn) {
  const idea = $('idea').value.trim();
  if (!idea) return toast('Write your idea first.');
  await withBusy(btn, async () => {
    pipelineStart('P5 · write program');
    S.idea = idea;
    const { prompt } = await step('[tool compose]', nextId('r13'), () => api('/api/tool/compose-program-prompt', { brief: brief(), idea }));
    S.programPrompt = prompt;
    const id = nextId('r14');
    const { program } = await step('[model_6 generate]~', id, () => api('/api/model6/program', { prompt }));
    S.program = { id, text: program };
    S.programFeatures = null; S.matches = []; S.programComposite = null;
  });
}

// ---------- P6 plan from program ----------
async function runPlanFromProgram(btn) {
  if (!S.program) return;
  await withBusy(btn, async () => {
    pipelineStart('P6 · plan from program');
    const b = brief(), program = S.program.text;
    const { features: r15 } = await step('[model_5 translate]', nextId('r15'), () => api('/api/model5/translate', { program }));
    S.programFeatures = r15;
    const { matches } = await step('[tool match]', 'r16*', () => api('/api/tool/match', { features: r15 }));
    S.matches = matches;
    renderProgram();
    const r4 = nextId('r4');
    const { features } = await step('[tool compose]', r4, () => api('/api/tool/compose-features', { matches }));
    S.analysis = { featuresId: r4, features, compare: r15 };
    const r5 = nextId('r5');
    const t = await step('[model_6 assign]', r5, () => api('/api/model6/assign', { program, features, brief: b }));
    S.analysis = { ...S.analysis, typologyId: r5, typology: t.typology, reason: t.reason };
    S.programComposite = { features, typology: t.typology, featuresId: r4, typologyId: r5, reason: t.reason };
    renderAnalysis();
    const { rooms } = await step('[model_3 generate]', nextId('r6'), () => api('/api/model3/rooms', { brief: b, features, typology: t.typology, program }));
    showDraft({ rooms, items: [] });
    const { items } = await step('[model_4 generate]', nextId('r7'), () => api('/api/model4/furnish', { brief: b, rooms, features, typology: t.typology, program }));
    const id = nextId('r17');
    const { plan: p } = await step('[tool compose]', id, () => api('/api/tool/compose-plan', { rooms, items, id, source: 'program (P6)' }));
    addPlan(p);
  });
}

// ---------- P7 program + human sketch ----------
function startSketchForProgram() {
  S.footprintFor = 'program';
  S.footprint = []; S.footprintClosed = false;
  setMode('draw');
}
async function runPlanFromProgramSketch(btn) {
  const c = S.programComposite;
  if (!c || !S.program) return toast('Run "Plan from program" first.');
  if (!S.footprintClosed) return toast('Draw and close a footprint first.');
  await withBusy(btn, async () => {
    pipelineStart('P7 · plan from program + sketch');
    const footprint = clone(S.footprint), program = S.program.text;
    S.analysis = { featuresId: c.featuresId, features: c.features, typologyId: c.typologyId, typology: c.typology, reason: c.reason };
    const { rooms } = await step('[model_3 generate]', nextId('r6'), () => api('/api/model3/rooms', { footprint, features: c.features, typology: c.typology, program }));
    showDraft({ footprint, rooms, items: [] });
    const { items } = await step('[model_4 generate]', nextId('r7'), () => api('/api/model4/furnish', { footprint, rooms, features: c.features, typology: c.typology, program }));
    const id = nextId('r18');
    const { plan: p } = await step('[tool compose]', id, () => api('/api/tool/compose-plan', { footprint, rooms, items, id, source: 'program + sketch (P7)' }));
    addPlan(p);
  });
}

// ---------- plans ----------
let draft = null; // intermediate spatial output shown while a pipeline runs
function showDraft(d) { draft = d; S.mode = 'edit'; renderCanvas(); renderButtons(); }
function addPlan(p) {
  draft = null;
  S.plans.push(p);
  S.planIdx = S.plans.length - 1;
  setMode('edit');
}

// ---------- canvas: r3 sketching (human generate) and r8 editing (human modify, P9) ----------
const canvas = $('canvas');
function viewBox() {
  const b = brief() || DEFAULT_BRIEF;
  let minX = 0, minY = 0, maxX = b.siteWidth, maxY = b.siteDepth;
  const p = draft || plan();
  if (p && S.mode === 'edit') {
    const pb = planBounds(p);
    minX = Math.min(minX, pb.minX); minY = Math.min(minY, pb.minY); maxX = Math.max(maxX, pb.maxX); maxY = Math.max(maxY, pb.maxY);
  }
  return { x: minX - 2, y: minY - 2, w: maxX - minX + 4, h: maxY - minY + 4 };
}
function innerSvg(svg) { return svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, ''); }

function renderCanvas() {
  const vb = viewBox();
  const b = brief() || DEFAULT_BRIEF;
  canvas.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const grid = `<defs><pattern id="g" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#e8e4da" stroke-width="0.03"/></pattern></defs>
    <rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" fill="url(#g)"/>
    <rect x="0" y="0" width="${b.siteWidth}" height="${b.siteDepth}" fill="none" stroke="#b9b2a3" stroke-width="0.06" stroke-dasharray="0.4 0.25"/>
    <text x="0" y="-0.4" font-size="0.5" fill="#999">site ${b.siteWidth} × ${b.siteDepth} m</text>`;
  let body = '';
  const shown = draft || plan();
  if (S.mode === 'edit' && shown) {
    body = innerSvg(planToSvg(working || shown, { interactive: !draft, viewBox: vb })).replace(/^<rect[^>]*\/>/, '');
  } else {
    if (plan()) body += `<g opacity="0.25">${innerSvg(planToSvg(plan(), { viewBox: vb })).replace(/^<rect[^>]*\/>/, '')}</g>`;
    const pts = S.footprint;
    if (pts.length) {
      const d = pts.map((p) => `${p.x},${p.y}`).join(' ');
      body += S.footprintClosed
        ? `<polygon points="${d}" fill="rgba(47,111,94,0.12)" stroke="#2f6f5e" stroke-width="0.12"/>`
        : `<polyline points="${d}" fill="none" stroke="#2f6f5e" stroke-width="0.12"/>`;
      body += pts.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="${i === 0 && !S.footprintClosed ? 0.3 : 0.18}" fill="${i === 0 ? '#e07a5f' : '#2f6f5e'}"/>`).join('');
      if (!S.footprintClosed && hover) body += `<line x1="${pts.at(-1).x}" y1="${pts.at(-1).y}" x2="${hover.x}" y2="${hover.y}" stroke="#2f6f5e" stroke-width="0.06" stroke-dasharray="0.2 0.15"/>`;
    }
    if (hover && !S.footprintClosed) body += `<circle cx="${hover.x}" cy="${hover.y}" r="0.12" fill="#2f6f5e" opacity="0.5"/>`;
  }
  canvas.innerHTML = grid + body;
  const hints = {
    draw: S.footprintClosed
      ? `Footprint closed (${polyArea(S.footprint).toFixed(1)} m²) for ${S.footprintFor === 'program' ? 'the program (P7)' : 'the brief (P3)'}. Generate a plan, or clear to redraw.`
      : `Click to place footprint corners (0.5 m snap, hold Shift for right angles). Click the orange first point to close.${S.footprintFor === 'program' ? ' Sketching for the program (P7).' : ''}`,
    edit: plan() ? 'Drag rooms to move them, drag the dark corner to resize. Each edit saves a new plan version (P9).' : 'No plan yet. Draw a footprint and generate one.',
  };
  $('hint').textContent = draft ? 'Generating… showing intermediate rooms.' : hints[S.mode];
}

let hover = null;
function svgPoint(evt) {
  const pt = canvas.createSVGPoint();
  pt.x = evt.clientX; pt.y = evt.clientY;
  return pt.matrixTransform(canvas.getScreenCTM().inverse());
}
const snap = (v) => Math.round(v * 2) / 2;
function snappedPoint(evt) {
  const p = svgPoint(evt);
  let q = { x: snap(p.x), y: snap(p.y) };
  const last = S.footprint.at(-1);
  if (evt.shiftKey && last) { if (Math.abs(q.x - last.x) > Math.abs(q.y - last.y)) q.y = last.y; else q.x = last.x; }
  return q;
}
function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a / 2);
}

// drag state for P9
let drag = null, working = null;
canvas.addEventListener('mousedown', (evt) => {
  if (S.mode === 'draw') {
    if (S.footprintClosed) return;
    const q = snappedPoint(evt);
    const first = S.footprint[0];
    if (first && S.footprint.length >= 3 && Math.hypot(q.x - first.x, q.y - first.y) < 0.6) S.footprintClosed = true;
    else if (!S.footprint.some((p) => p.x === q.x && p.y === q.y)) S.footprint.push(q);
    renderCanvas(); renderButtons();
    return;
  }
  if (draft || !plan()) return;
  const handle = evt.target.closest('[data-handle]');
  const roomEl = evt.target.closest('[data-room]');
  const roomId = handle?.dataset.handle || roomEl?.dataset.room;
  if (!roomId) return;
  working = clone(plan());
  const room = working.rooms.find((r) => r.id === roomId);
  drag = { kind: handle ? 'resize' : 'move', roomId, start: svgPoint(evt), orig: { ...room }, items: working.items.map((it) => ({ ...it })), moved: false };
  evt.preventDefault();
});
canvas.addEventListener('mousemove', (evt) => {
  if (S.mode === 'draw') { hover = S.footprintClosed ? null : snappedPoint(evt); renderCanvas(); return; }
  if (!drag) return;
  const p = svgPoint(evt);
  const dx = snap(p.x - drag.start.x), dy = snap(p.y - drag.start.y);
  const room = working.rooms.find((r) => r.id === drag.roomId);
  const o = drag.orig;
  if (drag.kind === 'move') {
    room.x = o.x + dx; room.y = o.y + dy;
    const inside = (it) => it.room === o.name || (it.x >= o.x - 0.3 && it.y >= o.y - 0.3 && it.x + it.w <= o.x + o.w + 0.3 && it.y + it.h <= o.y + o.h + 0.3);
    working.items = drag.items.map((it) => (inside(it) ? { ...it, x: it.x + dx, y: it.y + dy } : it));
  } else {
    room.w = Math.max(1, o.w + dx); room.h = Math.max(1, o.h + dy);
  }
  drag.moved = dx !== 0 || dy !== 0;
  renderCanvas();
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  if (drag.moved) { // P9 [human modify] r8_1 → r8_2
    const base = plan().id.split('_')[0];
    working.id = nextId(base);
    working.source = `edited from ${plan().id} (P9)`;
    working.createdAt = new Date().toISOString();
    S.plans.push(working);
    S.planIdx = S.plans.length - 1;
  }
  drag = null; working = null;
  renderAll();
});
canvas.addEventListener('mouseleave', () => { hover = null; if (S.mode === 'draw') renderCanvas(); });

function setMode(m) { S.mode = m; hover = null; renderAll(); }
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('clearFootprint').onclick = () => { S.footprint = []; S.footprintClosed = false; S.footprintFor = 'brief'; setMode('draw'); };

// ---------- rendering ----------
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function renderAnalysis() {
  const a = S.analysis;
  if (!a) { $('typology').innerHTML = 'No typology yet'; $('typology').className = 'typology muted'; $('features').innerHTML = ''; $('targets').innerHTML = ''; return; }
  $('typology').className = 'typology';
  $('typology').innerHTML = a.typology ? `${escapeHtml(a.typology)} <span class="tag">${a.typologyId}</span><small>${escapeHtml(a.reason || '')}</small>` : '<span class="muted">classifying…</span>';
  const spec = META.features;
  $('features').innerHTML = `<div class="muted" style="font-size:11px">Features <span class="tag">${a.featuresId}</span></div>` + Object.entries(a.features || {}).map(([k, v]) => {
    const s = spec[k] || { min: 0, max: 1 };
    const pct = (x) => Math.max(0, Math.min(100, ((x - s.min) / (s.max - s.min)) * 100));
    const marker = a.compare ? `<i style="left:${pct(a.compare[k])}%"></i>` : '';
    return `<div class="feat" title="${escapeHtml(s.desc || '')}"><span>${k}</span><div class="bar"><span style="width:${pct(v)}%"></span>${marker}</div><span class="v">${v}${s.unit ? ' ' + s.unit : ''}</span></div>`;
  }).join('') + (a.compare ? '<div class="legend"><b>|</b> marks the program\'s own features (r15). Bars show the blended precedent features (r4).</div>' : '');
  $('targets').innerHTML = a.targets ? `<div class="muted" style="font-size:11px">Typology targets <span class="tag">r9</span></div><table>${Object.entries(a.targets).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>` : '';
}

function renderPlanVersions() {
  $('planVersions').innerHTML = S.plans.map((p, i) => `<button data-i="${i}" class="${i === S.planIdx ? 'active' : ''}" title="${escapeHtml(p.source)}">${p.id}</button>`).join('') || '<span class="muted">none yet</span>';
  $('planVersions').querySelectorAll('button').forEach((b) => b.onclick = () => { S.planIdx = Number(b.dataset.i); setMode('edit'); });
}

function renderDescription() {
  const d = desc();
  const ta = $('description');
  ta.disabled = !d;
  if (document.activeElement !== ta) ta.value = d ? d.text : '';
  $('descVersion').textContent = d ? d.id : '—';
  const p = plan();
  $('descStatus').textContent = d ? `${d.source}; describes ${d.planId}${p && p.id !== d.planId ? ` (current plan is ${p.id})` : ''}` : '';
  const sel = $('descHistory');
  sel.hidden = S.descriptions.length < 2;
  sel.innerHTML = S.descriptions.map((x, i) => `<option value="${i}" ${i === S.descIdx ? 'selected' : ''}>${x.id} · ${x.source}</option>`).join('');
}

function renderProgram() {
  $('programBox').hidden = !S.program;
  if (S.program) { $('program').textContent = S.program.text; $('programVersion').textContent = S.program.id; }
  $('matchesBox').hidden = !S.matches.length;
  $('matches').innerHTML = S.matches.map((m) => `<li><span><b>${escapeHtml(m.name)}</b> · ${escapeHtml(m.typology)}</span><span class="muted">d = ${m.distance}</span></li>`).join('');
}

function renderButtons() {
  if (busy) return;
  $('genFromBrief').disabled = !S.footprintClosed;
  $('genFromProgramSketch').disabled = !(S.footprintClosed && S.programComposite);
  $('sketchForProgram').disabled = !S.programComposite;
  $('describe').disabled = !plan();
  $('regenerate').disabled = !plan() || !desc();
  $('exportReport').disabled = !plan() || !desc();
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === S.mode));
}

function renderAll() {
  $('briefVersion').textContent = S.briefs[S.briefIdx]?.id || 'r1_1';
  renderBriefProposal(); renderMood(); renderCanvas(); renderAnalysis(); renderPlanVersions(); renderDescription(); renderProgram(); renderButtons();
}

// ---------- session save / load ----------
$('saveSession').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }));
  a.download = 'plan-studio-session.json';
  a.click();
};
$('loadSession').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { Object.assign(S, JSON.parse(await f.text())); writeBriefForm(brief()); $('idea').value = S.idea || ''; renderAll(); } catch (err) { toast(`Could not load session: ${err.message}`); }
};

// ---------- wiring ----------
$('expandBrief').onclick = (e) => runExpandBrief(e.currentTarget);
$('moodBoard').onclick = (e) => runMoodBoard(e.currentTarget);
$('genFromBrief').onclick = (e) => runPlanFromBrief(e.currentTarget);
$('describe').onclick = (e) => runDescribe(e.currentTarget);
$('regenerate').onclick = (e) => runDescribe(e.currentTarget, { regenerate: true });
$('exportReport').onclick = (e) => runExport(e.currentTarget);
$('writeProgram').onclick = (e) => runWriteProgram(e.currentTarget);
$('planFromProgram').onclick = (e) => runPlanFromProgram(e.currentTarget);
$('sketchForProgram').onclick = startSketchForProgram;
$('genFromProgramSketch').onclick = (e) => runPlanFromProgramSketch(e.currentTarget);

(async function init() {
  try { META = await (await fetch('/api/meta')).json(); } catch { /* offline: bars use defaults */ }
  S.briefs = [{ id: nextId('r1'), brief: { ...DEFAULT_BRIEF } }];
  writeBriefForm(brief());
  renderAll();
})();
