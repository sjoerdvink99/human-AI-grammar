// System X — client state and views. Identifiers follow design.json (r1…r17); see README "Design → code".
import { evaluateContent, generateLayouts, composeCanvas, renderCanvas, canvasToSvg, layoutThumbnail, FONT_STACKS } from './tools.js';

const FACT_TYPES = ['value', 'trend', 'comparison', 'proportion', 'rank', 'event', 'other'];
const TONES = ['formal', 'playful', 'minimal', 'bold', 'warm'];
const STORAGE_KEY = 'system-x-project-v1';

const blank = () => ({
  stage: 1,
  source_text: '', // r1
  intent: '', // r2
  sections: [], sections_1: null, // r3 (r3_2 current, r3_1 kept for revert)
  outline: null, // r4
  facts: [], facts_1: null, // r5 (r5_2 current, r5_1 kept)
  fact_types: [], // r6
  keywords: [], keywords_1: null, // r7
  icon_prompts: [], icon_prompts_1: null, // r8
  icons: [], // r9
  style_spec: null, style_spec_1: null, // r10
  illustrations: [], // r11
  tone: null, // r12
  restyle_history: [], // P4 loop rounds
  content_metrics: null, // r13
  layout_candidates: [], // r14
  layout: null, // r15
  canvas: null, canvas_1: null, // r16 (r16_1 composed, r16_2 edited)
  svg_code: '', // r17
});

let state = load() || blank();
let selectedEl = null;

function load() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; } }
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(state)), 250); }

// ---------- helpers ----------
const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clone = (x) => JSON.parse(JSON.stringify(x));
function toast(msg, error = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (error ? ' error' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), error ? 7000 : 3000);
}
let busyTimer;
function busy(msg) {
  const b = $('#busy');
  if (!msg) { b.hidden = true; clearInterval(busyTimer); return; }
  $('#busy-msg').innerHTML = msg; b.hidden = false;
  const t0 = Date.now(); clearInterval(busyTimer);
  const tick = () => ($('#busy-time').textContent = `${Math.round((Date.now() - t0) / 1000)}s`);
  tick(); busyTimer = setInterval(tick, 1000);
}
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
async function run(steps) {
  try {
    for (const [msg, fn] of steps) { busy(msg); await fn(); save(); }
  } catch (e) { toast(e.message, true); }
  finally { busy(null); render(); }
}
function highlight(text, kw) {
  const i = kw ? text.toLowerCase().indexOf(kw.toLowerCase()) : -1;
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + kw.length)) + '</mark>' + esc(text.slice(i + kw.length));
}
const op = (s) => `<span class="op">${esc(s)}</span>`;

// ---------- stages ----------
const STAGES = [
  { n: 1, title: 'Content', sub: 'P1 · extract & edit', ready: () => true, done: () => state.facts.length > 0 },
  { n: 2, title: 'Icons', sub: 'P2 · keywords → icons', ready: () => state.facts.length > 0, done: () => state.icons.length > 0 },
  { n: 3, title: 'Style', sub: 'P3/P4 · spec, tone, art', ready: () => state.sections.length > 0 && state.icon_prompts.length > 0, done: () => state.illustrations.length > 0 },
  { n: 4, title: 'Layout', sub: 'P5 · evaluate & choose', ready: () => !!state.style_spec && state.icons.length > 0, done: () => !!state.layout },
  { n: 5, title: 'Compose & export', sub: 'P6 · edit canvas, SVG', ready: () => !!state.layout, done: () => !!state.svg_code },
];

function renderStepper() {
  $('#stepper').innerHTML = STAGES.map((s) => `
    <button class="step ${state.stage === s.n ? 'active' : ''} ${s.done() ? 'done' : ''}" data-stage="${s.n}" ${s.ready() ? '' : 'disabled'}>
      <span class="n">${s.done() ? '✓' : s.n}</span>${s.title}<small>${s.sub}</small></button>`).join('');
}

function render() {
  if (!STAGES[state.stage - 1].ready()) state.stage = 1;
  renderStepper();
  const views = { 1: viewContent, 2: viewIcons, 3: viewStyle, 4: viewLayout, 5: viewCompose };
  $('#stage').innerHTML = views[state.stage]();
  if (state.stage === 5) mountCanvas();
}

// ===== Stage 1 — Process 1 =====
function outlineSvg(outline) {
  if (!outline) return '';
  const secs = outline.nodes.filter((n) => n.id !== 'title');
  const W = Math.max(600, secs.length * 150), nodeW = 130, y0 = 30, y1 = 140;
  const pos = { title: { x: W / 2, y: y0 } };
  secs.forEach((n, i) => (pos[n.id] = { x: (W / secs.length) * (i + 0.5), y: y1 }));
  const colors = { sequence: '#3755d6', cause: '#c8463d', contrast: '#c9821b', elaboration: '#a9b0c0' };
  const links = outline.links.map((l) => {
    const a = pos[l.source], b = pos[l.target];
    if (!a || !b) return '';
    if (l.source === 'title') return `<line x1="${a.x}" y1="${a.y + 16}" x2="${b.x}" y2="${b.y - 16}" stroke="${colors[l.type]}" stroke-width="1.5"/>`;
    const mx = (a.x + b.x) / 2, dy = 30 + Math.abs(b.x - a.x) / 6;
    return `<path d="M${a.x} ${a.y + 16} Q${mx} ${a.y + 16 + dy} ${b.x} ${b.y + 16}" fill="none" stroke="${colors[l.type]}" stroke-width="2" marker-end="url(#arr)"/>
      <text x="${mx}" y="${a.y + 16 + dy / 2 + 14}" font-size="10" text-anchor="middle" fill="${colors[l.type]}">${l.type}</text>`;
  }).join('');
  const nodes = Object.entries(pos).map(([id, p]) => {
    const n = outline.nodes.find((x) => x.id === id);
    const full = n?.label || id;
    const label = full.length > 20 ? full.slice(0, 19) + '…' : full;
    return `<g><rect x="${p.x - nodeW / 2}" y="${p.y - 16}" width="${nodeW}" height="32" rx="16" fill="${id === 'title' ? '#1d2433' : '#e8edff'}"/>
      <text x="${p.x}" y="${p.y + 4}" font-size="11" text-anchor="middle" fill="${id === 'title' ? '#fff' : '#1d2433'}">${esc(label)}</text><title>${esc(full)}</title></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} 230" xmlns="http://www.w3.org/2000/svg"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#667"/></marker></defs>${links}${nodes}</svg>`;
}

function viewContent() {
  const typeOf = Object.fromEntries(state.fact_types.map((t) => [t.factId, t.type]));
  const origS = Object.fromEntries((state.sections_1 || []).map((s) => [s.id, s]));
  const origF = Object.fromEntries((state.facts_1 || []).map((f) => [f.id, f]));
  const hasContent = state.sections.length > 0;
  return `
  <h2>1 · Content</h2>
  <p class="lead">Paste a document and say what the infographic should do. The model extracts sections, a narrative outline and typed data facts, which you can then edit.</p>
  <div class="panel">
    <label><b>Source document</b> <span class="muted">(r1)</span></label>
    <textarea id="source_text" rows="9" placeholder="Paste an article, report or notes…">${esc(state.source_text)}</textarea>
    <label style="display:block;margin-top:10px"><b>Intent</b> <span class="muted">(r2 — audience, focus, purpose)</span></label>
    <input type="text" id="intent" value="${esc(state.intent)}" placeholder="e.g. A one-page explainer for city council members, focus on costs and benefits" />
    <div class="row" style="margin-top:12px">
      <button data-action="extract">${hasContent ? 'Re-extract' : 'Extract content'}</button>
      ${op('[model_1 extract] → sections + outline')} ${op('[model_1 extract] → facts + types')}
    </div>
  </div>
  ${hasContent ? `
  <div class="panel outline"><h3 style="margin-top:0">Narrative outline <span class="muted">(r4 graph)</span></h3>${outlineSvg(state.outline)}</div>
  <div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Sections & facts <span class="muted">(r3, r5 editable · r6 labels)</span></h3>
      <div class="row"><button class="ghost small" data-action="add-section">+ Section</button><button class="ghost small" data-action="revert-content">Revert to extracted</button></div></div>
    ${state.sections.map((s, i) => {
      const edited = !origS[s.id] || origS[s.id].heading !== s.heading || origS[s.id].text !== s.text;
      return `<div class="section-card ${edited ? 'edited' : ''}">
        <div class="head"><span class="badge">${s.id}</span><input type="text" data-sec="${i}" data-field="heading" value="${esc(s.heading)}" />
          <button class="ghost small danger" data-action="del-section" data-i="${i}">Delete</button></div>
        <textarea rows="2" data-sec="${i}" data-field="text">${esc(s.text)}</textarea>
        ${state.facts.map((f, j) => f.sectionId !== s.id ? '' : `
          <div class="fact-row ${origF[f.id] && origF[f.id].text === f.text ? '' : 'edited'}">
            <span class="badge">${f.id}</span><input type="text" data-fact="${j}" value="${esc(f.text)}" />
            <span class="badge ${typeOf[f.id] || ''}" title="Fact type (r6, model label)">${typeOf[f.id] || 'unlabelled'}</span>
            <button class="ghost small danger" data-action="del-fact" data-i="${j}">✕</button></div>`).join('')}
        <div style="margin:6px 0 0 24px"><button class="ghost small" data-action="add-fact" data-sid="${s.id}">+ Fact</button></div>
      </div>`;
    }).join('')}
    <div class="row" style="justify-content:flex-end"><button data-goto="2">Continue to icons →</button></div>
  </div>` : '<div class="empty">No content yet. Tip: click “Load example” in the top bar.</div>'}`;
}

async function doExtract() {
  state.source_text = $('#source_text').value; state.intent = $('#intent').value;
  if (state.source_text.trim().length < 40) return toast('Paste a longer source document (at least a few sentences).', true);
  const keep = { source_text: state.source_text, intent: state.intent };
  await run([
    ['<b>model_1</b> extracting sections and outline…', async () => {
      const r = await api('/api/p1/extract-sections', { source_text: state.source_text, intent: state.intent });
      state = { ...blank(), ...keep, stage: 1, sections: r.sections, sections_1: clone(r.sections), outline: r.outline };
    }],
    ['<b>model_1</b> extracting data facts and their types…', async () => {
      const r = await api('/api/p1/extract-facts', { sections: state.sections, outline: state.outline });
      state.facts = r.facts; state.facts_1 = clone(r.facts); state.fact_types = r.fact_types;
    }],
  ]);
}

// ===== Stage 2 — Process 2 =====
function viewIcons() {
  const kwOf = Object.fromEntries(state.keywords.map((k) => [k.factId, k.keyword]));
  const prOf = Object.fromEntries(state.icon_prompts.map((p) => [p.factId, p.prompt]));
  const icOf = Object.fromEntries(state.icons.map((p) => [p.factId, p.svg]));
  const typeOf = Object.fromEntries(state.fact_types.map((t) => [t.factId, t.type]));
  const has = state.icons.length > 0;
  return `
  <h2>2 · Icons</h2>
  <p class="lead">The model selects a keyword in each fact, writes an icon prompt for it, and draws the icon. You can then refine the keywords and prompts. Your edited prompts carry forward to the style step.</p>
  <div class="panel row">
    <button data-action="icons">${has ? 'Regenerate keywords, prompts & icons' : 'Generate icons'}</button>
    ${op('[model_1 extract] → keywords')} ${op('[model_1 generate]~ → icon prompts')} ${op('[model_1 translate] → icons')}
  </div>
  ${has ? `<div class="icon-grid">${state.facts.map((f) => {
    const kw = kwOf[f.id] || '';
    const ok = kw && f.text.toLowerCase().includes(kw.toLowerCase());
    return `<div class="icon-card">
      <div class="ico" title="r9 icon">${icOf[f.id] || '—'}</div>
      <div>
        <div class="fact"><span class="badge ${typeOf[f.id]}">${typeOf[f.id] || ''}</span> ${highlight(f.text, kw)}</div>
        <label class="muted" style="font-size:11px">Keyword (r7 — must occur in the fact)</label>
        <input type="text" data-kw="${f.id}" value="${esc(kw)}" />
        <div class="err" data-kwerr="${f.id}">${ok ? '' : 'Keyword is not in the fact text.'}</div>
        <label class="muted" style="font-size:11px">Icon prompt (r8)</label>
        <textarea rows="2" data-prompt="${f.id}">${esc(prOf[f.id] || '')}</textarea>
      </div></div>`;
  }).join('')}</div>
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button data-goto="3">Continue to style →</button></div>` : ''}`;
}

async function doIcons() {
  await run([
    ['<b>model_1</b> selecting keywords in facts…', async () => {
      const r = await api('/api/p2/extract-keywords', { facts: state.facts, fact_types: state.fact_types });
      state.keywords = r.keywords; state.keywords_1 = clone(r.keywords);
    }],
    ['<b>model_1</b> writing icon prompts…', async () => {
      const r = await api('/api/p2/generate-icon-prompts', { facts: state.facts, fact_types: state.fact_types, keywords: state.keywords });
      state.icon_prompts = r.icon_prompts; state.icon_prompts_1 = clone(r.icon_prompts);
    }],
    ['<b>model_1</b> translating prompts into SVG icons…', async () => {
      const r = await api('/api/p2/translate-icons', { icon_prompts: state.icon_prompts });
      state.icons = r.icons;
    }],
  ]);
}

// ===== Stage 3 — Processes 3 and 4 =====
function viewStyle() {
  const s = state.style_spec;
  return `
  <h2>3 · Style</h2>
  <p class="lead">The model proposes a style spec from your sections, facts and icon prompts. Edit it directly, or restyle everything in a different tone. Then a second model draws the illustrations.</p>
  <div class="panel row">
    <button data-action="style">${s ? 'Regenerate style spec' : 'Generate style spec'}</button> ${op('[model_1 generate]~ → style spec (r10)')}
  </div>
  ${s ? `
  <div class="grid2">
    <div class="panel">
      <h3 style="margin-top:0">Style spec <span class="muted">(r10 — editable)</span></h3>
      <label class="muted">Title</label><input type="text" data-spec="title" value="${esc(s.title)}" />
      <label class="muted">Subtitle</label><input type="text" data-spec="subtitle" value="${esc(s.subtitle)}" />
      <label class="muted" style="display:block;margin-top:8px">Palette</label>
      <div class="swatches">${Object.entries(s.palette).map(([k, v]) => `<div class="swatch"><input type="color" data-color="${k}" value="${v}" />${k}</div>`).join('')}</div>
      <div class="row" style="margin-top:8px">
        <div style="flex:1"><label class="muted">Font</label><select data-spec="font">${Object.keys(FONT_STACKS).map((f) => `<option ${f === s.font ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
        <div style="flex:1"><label class="muted">Tone</label><div><span class="badge">${esc(s.tone)}</span></div></div>
      </div>
      <label class="muted" style="display:block;margin-top:8px">Illustration prompts</label>
      ${s.illustration_prompts.map((p, i) => `<div class="row" style="margin-bottom:4px;flex-wrap:nowrap"><textarea rows="2" data-ilp="${i}">${esc(p)}</textarea><button class="ghost small danger" data-action="del-ilp" data-i="${i}">✕</button></div>`).join('')}
      ${s.illustration_prompts.length < 3 ? '<button class="ghost small" data-action="add-ilp">+ Prompt</button>' : ''}
      <div class="row" style="margin-top:10px"><button class="ghost small" data-action="revert-spec" ${state.style_spec_1 ? '' : 'disabled'}>Reset to generated spec</button></div>
    </div>
    <div>
      <div class="panel">
        <h3 style="margin-top:0">Restyle in a tone <span class="muted">(r12 → loop)</span></h3>
        <p class="muted" style="margin-top:0">Rewrites the style spec and every section text in the chosen tone. ${op('[human specify] → [model_1 generate]~')}</p>
        <div class="row">${TONES.map((t) => `<button class="${state.tone === t ? '' : 'ghost'}" data-action="restyle" data-tone="${t}">${t}</button>`).join('')}</div>
        ${state.restyle_history.length ? `<h3>Earlier rounds</h3><ol class="history">${state.restyle_history.map((h, i) => `<li>${esc(h.label)} — “${esc(h.style_spec.title)}” <button class="ghost small" data-action="revert-round" data-i="${i}">Revert</button></li>`).join('')}</ol>` : ''}
      </div>
      <div class="panel">
        <h3 style="margin-top:0">Preview</h3>
        <div style="background:${s.palette.background};border-radius:8px;padding:14px;font-family:${FONT_STACKS[s.font]}">
          <div style="color:${s.palette.primary};font-weight:800;font-size:20px">${esc(s.title)}</div>
          <div style="color:${s.palette.text}">${esc(s.subtitle)}</div>
          <div style="margin-top:8px;border-left:4px solid ${s.palette.primary};background:${s.palette.secondary}22;padding:8px;color:${s.palette.text}">
            <b style="color:${s.palette.primary}">${esc(state.sections[0]?.heading || '')}</b><br/>${esc(state.sections[0]?.text || '')}
            <div style="color:${s.palette.accent};margin-top:4px">● accent</div></div>
        </div>
      </div>
    </div>
  </div>
  <div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Illustrations <span class="muted">(r11)</span></h3>
      <div class="row"><button data-action="illustrate">${state.illustrations.length ? 'Redraw illustrations' : 'Draw illustrations'}</button> ${op('[model_2 generate]~')}</div></div>
    ${state.illustrations.length ? `<div class="gallery" style="margin-top:10px">${state.illustrations.map((il, i) => `<div class="ill"><div class="art">${il.svg}</div><div class="muted" style="font-size:12px">${esc(il.prompt)}</div><button class="ghost small danger" data-action="del-ill" data-i="${i}">Remove</button></div>`).join('')}</div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button data-goto="4">Continue to layout →</button></div>` : '<p class="muted">No illustrations yet. You can also continue without them.</p><div class="row" style="justify-content:flex-end"><button class="ghost" data-goto="4">Continue without illustrations →</button></div>'}
  </div>` : ''}`;
}

async function doStyle() {
  await run([['<b>model_1</b> designing the style spec…', async () => {
    const r = await api('/api/p3/generate-style-spec', { sections: state.sections, facts: state.facts, icon_prompts: state.icon_prompts });
    state.style_spec = r.style_spec; state.style_spec_1 = clone(r.style_spec); state.tone = r.style_spec.tone; state.restyle_history = [];
  }]]);
}
async function doIllustrate() {
  await run([['<b>model_2</b> (illustrator) drawing illustrations…', async () => {
    const r = await api('/api/p3/generate-illustrations', { style_spec: state.style_spec, icon_prompts: state.icon_prompts });
    state.illustrations = r.illustrations;
  }]]);
}
async function doRestyle(tone) {
  state.tone = tone; // r12
  const before = { label: `before “${tone}”`, style_spec: clone(state.style_spec), sections: clone(state.sections) };
  await run([[`<b>model_1</b> restyling in a <i>${esc(tone)}</i> tone…`, async () => {
    const r = await api('/api/p4/restyle', { style_spec: state.style_spec, sections: state.sections, tone });
    state.restyle_history.push(before);
    state.style_spec = r.style_spec; state.sections = r.sections;
  }]]);
}

// ===== Stage 4 — Process 5 =====
function viewLayout() {
  // [tool_1 evaluate] and [tool_2 generate] are deterministic: recompute from the current state on entry.
  state.content_metrics = evaluateContent(state);
  state.layout_candidates = generateLayouts({ ...state, content_metrics: state.content_metrics });
  if (state.layout) {
    const fresh = state.layout_candidates.find((l) => l.id === state.layout.id);
    if (fresh) state.layout = fresh;
  }
  save();
  const m = state.content_metrics;
  const pct = (x) => `${Math.round(x * 100)}%`;
  return `
  <h2>4 · Layout</h2>
  <p class="lead">The tools score the content and propose layouts that fit it. Pick one.</p>
  <div class="panel">
    <h3 style="margin-top:0">Content evaluation <span class="muted">(r13)</span> ${op('[tool_1 evaluate]')}</h3>
    <div class="metrics">
      <div class="metric"><b>${m.sectionCount}</b>sections</div><div class="metric"><b>${m.factCount}</b>facts</div>
      <div class="metric"><b>${m.avgSectionWords}</b>avg words / section</div><div class="metric"><b>${m.totalWords}</b>total words</div>
      <div class="metric"><b>${pct(m.iconCoverage)}</b>facts with icon</div><div class="metric"><b>${pct(m.keywordCoverage)}</b>keywords valid</div>
      <div class="metric"><b>${m.illustrationCount}</b>illustrations</div>
      <div class="metric"><b>${Object.entries(m.linkTypes).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', ') || '—'}</b>outline links</div>
    </div>
    ${m.warnings.length ? `<ul class="warnings">${m.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p style="color:var(--ok)">No issues found.</p>'}
  </div>
  <div class="panel">
    <h3 style="margin-top:0">Layout candidates <span class="muted">(r14, ranked by fit)</span> ${op('[tool_2 generate]')} ${op('[human select]')}</h3>
    <div class="layouts">${state.layout_candidates.map((l) => `
      <button class="layout-card ${state.layout?.id === l.id ? 'selected' : ''}" data-action="pick-layout" data-id="${l.id}">
        <div class="thumb">${layoutThumbnail(l)}</div>
        <div style="margin-top:6px"><b>${esc(l.name)}</b></div>
        <div class="muted" style="font-size:12px">fit ${Math.round(l.score * 100)} · ${l.width}×${l.height}</div>
        <div class="bar"><div style="width:${Math.round(l.score * 100)}%"></div></div>
      </button>`).join('')}</div>
    ${state.layout ? `<div class="row" style="justify-content:flex-end;margin-top:12px"><button data-goto="5">Compose with “${esc(state.layout.name)}” →</button></div>` : ''}
  </div>`;
}

// ===== Stage 5 — Process 6 =====
function compose() {
  state.canvas = composeCanvas(state); // [tool_3 compose] -> r16_1
  state.canvas_1 = clone(state.canvas);
  state.svg_code = '';
  selectedEl = null;
  save();
}

function viewCompose() {
  if (!state.canvas || state.canvas.layoutId !== state.layout.id) compose();
  return `
  <h2>5 · Compose & export</h2>
  <p class="lead">The tool composes the infographic from your content and the chosen layout. Drag elements to move them, select one to edit it, then export to SVG.</p>
  <div class="panel row">
    <button class="ghost" data-action="recompose">Recompose from layout</button>
    <button class="ghost" data-action="reset-canvas">Undo all edits</button>
    <span style="flex:1"></span>
    ${op('[tool_3 compose]')} ${op('[human modify]')} ${op('[tool_3 translate]')}
    <button data-action="export-svg">Export SVG code</button>
  </div>
  <div class="editor">
    <div class="canvas-wrap" id="canvas-wrap"></div>
    <div class="panel inspector" id="inspector"></div>
  </div>
  <div id="export"></div>`;
}

function mountCanvas() {
  drawCanvas(); drawInspector(); drawExport();
}
function drawCanvas() {
  const wrap = $('#canvas-wrap'); if (!wrap) return;
  wrap.innerHTML = renderCanvas(state.canvas, true);
  const el = state.canvas.elements.find((e) => e.id === selectedEl);
  if (el) {
    const svg = wrap.querySelector('svg');
    const g = svg.querySelector(`[data-id="${CSS.escape(el.id)}"]`);
    try {
      const bb = g.getBBox();
      svg.insertAdjacentHTML('beforeend', `<rect class="sel-outline" x="${bb.x - 3}" y="${bb.y - 3}" width="${bb.width + 6}" height="${bb.height + 6}"/>`);
    } catch { /* not rendered */ }
  }
}
function drawInspector() {
  const box = $('#inspector'); if (!box) return;
  const el = state.canvas.elements.find((e) => e.id === selectedEl);
  if (!el) { box.innerHTML = '<h3 style="margin-top:0">Inspector</h3><p class="muted">Click an element on the canvas to edit it. Drag to move.</p>'; return; }
  const f = (label, prop, type = 'number', extra = '') => `<label>${label}</label><input type="${type === 'number' ? 'text' : type}" data-prop="${prop}" data-num="${type === 'number'}" value="${esc(el[prop] ?? '')}" ${extra}/>`;
  box.innerHTML = `<h3 style="margin-top:0">${esc(el.kind)} <span class="muted">${esc(el.id)}</span></h3>
    ${el.kind === 'text' ? `<label>Text</label><textarea rows="4" data-prop="text">${esc(el.text)}</textarea>${f('Font size', 'size')}${f('Line height', 'lh')}${f('Width', 'w')}${f('Colour', 'fill', 'color')}
      <label>Weight</label><select data-prop="weight">${[400, 500, 700, 800].map((w) => `<option ${+el.weight === w ? 'selected' : ''}>${w}</option>`).join('')}</select>` : ''}
    ${el.kind === 'rect' ? `${f('Fill', 'fill', 'color')}${f('Opacity', 'opacity')}${f('Width', 'w')}${f('Height', 'h')}${f('Corner radius', 'rx')}` : ''}
    ${el.kind === 'svg' ? `${f('Colour (icons)', 'color', 'color')}${f('Width', 'w')}${f('Height', 'h')}` : ''}
    <div class="grid2">${f('X', 'x')}${f('Y', 'y')}</div>
    <div class="row" style="margin-top:12px">
      <button class="ghost small" data-action="el-front">Bring to front</button>
      <button class="ghost small" data-action="el-back">Send back</button>
      <button class="ghost small danger" data-action="el-delete">Delete</button>
    </div>`;
}
function highlightXml(code) {
  return esc(code)
    .replace(/(&lt;\/?)([\w:-]+)/g, '$1<span class="tag">$2</span>')
    .replace(/([\w:-]+)=(&quot;.*?&quot;)/g, '<span class="attr">$1</span>=<span class="val">$2</span>');
}
function drawExport() {
  const box = $('#export'); if (!box) return;
  box.innerHTML = state.svg_code ? `<div class="panel" style="margin-top:14px">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">SVG code <span class="muted">(r17)</span></h3>
      <div class="row"><button class="ghost small" data-action="copy-svg">Copy</button><button class="small" data-action="download-svg">Download .svg</button></div></div>
    <pre class="code">${highlightXml(state.svg_code)}</pre></div>` : '';
}

// canvas direct manipulation (human modify r16_1 -> r16_2)
let drag = null;
function svgPoint(svg, evt) {
  const pt = svg.createSVGPoint(); pt.x = evt.clientX; pt.y = evt.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}
document.addEventListener('pointerdown', (e) => {
  const g = e.target.closest?.('#canvas-wrap g.el');
  if (!g) return;
  const id = g.dataset.id;
  const el = state.canvas.elements.find((x) => x.id === id);
  if (!el || el.locked) { selectedEl = null; drawCanvas(); drawInspector(); return; }
  e.preventDefault();
  selectedEl = id;
  const svg = $('#canvas-wrap svg');
  const p = svgPoint(svg, e);
  drag = { id, svg, g, x0: p.x, y0: p.y, ex: el.x, ey: el.y, moved: false };
  drawInspector();
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = svgPoint(drag.svg, e);
  const dx = p.x - drag.x0, dy = p.y - drag.y0;
  if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
  const g = drag.svg.querySelector(`[data-id="${CSS.escape(drag.id)}"]`);
  if (g) g.setAttribute('transform', `translate(${dx} ${dy})`);
});
document.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const el = state.canvas.elements.find((x) => x.id === drag.id);
  if (drag.moved && el) {
    const p = svgPoint(drag.svg, e);
    el.x = Math.round(drag.ex + p.x - drag.x0); el.y = Math.round(drag.ey + p.y - drag.y0);
    state.svg_code = ''; save();
  }
  drag = null; drawCanvas(); drawInspector(); drawExport();
});

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-stage],[data-goto],[data-action]');
  if (!t) return;
  if (t.dataset.stage || t.dataset.goto) { state.stage = Number(t.dataset.stage || t.dataset.goto); save(); render(); window.scrollTo(0, 0); return; }
  const a = t.dataset.action, i = Number(t.dataset.i);
  switch (a) {
    case 'extract': return doExtract();
    case 'add-section': {
      const n = Math.max(0, ...state.sections.map((s) => +s.id.slice(1))) + 1;
      state.sections.push({ id: `s${n}`, heading: 'New section', text: '' }); break;
    }
    case 'del-section': {
      const sid = state.sections[i].id;
      state.sections.splice(i, 1);
      const gone = new Set(state.facts.filter((f) => f.sectionId === sid).map((f) => f.id));
      state.facts = state.facts.filter((f) => !gone.has(f.id)); break;
    }
    case 'add-fact': {
      const n = Math.max(0, ...state.facts.map((f) => +f.id.slice(1))) + 1;
      state.facts.push({ id: `f${n}`, sectionId: t.dataset.sid, text: '' }); break;
    }
    case 'del-fact': state.facts.splice(i, 1); break;
    case 'revert-content': state.sections = clone(state.sections_1); state.facts = clone(state.facts_1); break;
    case 'icons': return doIcons();
    case 'style': return doStyle();
    case 'illustrate': return doIllustrate();
    case 'restyle': return doRestyle(t.dataset.tone);
    case 'revert-round': {
      const h = state.restyle_history[i];
      state.style_spec = clone(h.style_spec); state.sections = clone(h.sections);
      state.restyle_history = state.restyle_history.slice(0, i); break;
    }
    case 'revert-spec': state.style_spec = clone(state.style_spec_1); break;
    case 'add-ilp': state.style_spec.illustration_prompts.push(''); break;
    case 'del-ilp': state.style_spec.illustration_prompts.splice(i, 1); break;
    case 'del-ill': state.illustrations.splice(i, 1); break;
    case 'pick-layout': state.layout = state.layout_candidates.find((l) => l.id === t.dataset.id); break; // r15
    case 'recompose': if (confirm('Recompose from the layout? Your canvas edits will be lost.')) compose(); break;
    case 'reset-canvas': state.canvas = clone(state.canvas_1); state.svg_code = ''; selectedEl = null; break;
    case 'export-svg': state.svg_code = canvasToSvg(state.canvas); save(); drawExport(); $('#export').scrollIntoView({ behavior: 'smooth' }); return;
    case 'copy-svg': await navigator.clipboard.writeText(state.svg_code); return toast('SVG copied');
    case 'download-svg': return download('infographic.svg', state.svg_code, 'image/svg+xml');
    case 'el-delete': state.canvas.elements = state.canvas.elements.filter((x) => x.id !== selectedEl); selectedEl = null; state.svg_code = ''; save(); return mountCanvas();
    case 'el-front': case 'el-back': {
      const els = state.canvas.elements, k = els.findIndex((x) => x.id === selectedEl);
      const [el] = els.splice(k, 1);
      if (a === 'el-front') els.push(el); else els.splice(1, 0, el); // keep background first
      state.svg_code = ''; save(); return mountCanvas();
    }
    default: return;
  }
  save(); render();
});

document.addEventListener('input', (e) => {
  const t = e.target, d = t.dataset;
  if (t.id === 'source_text') state.source_text = t.value;
  else if (t.id === 'intent') state.intent = t.value;
  else if (d.sec != null) state.sections[+d.sec][d.field] = t.value;
  else if (d.fact != null) state.facts[+d.fact].text = t.value;
  else if (d.kw != null) {
    const k = state.keywords.find((x) => x.factId === d.kw); k.keyword = t.value;
    const f = state.facts.find((x) => x.id === d.kw);
    const ok = t.value && f.text.toLowerCase().includes(t.value.toLowerCase());
    $(`[data-kwerr="${d.kw}"]`).textContent = ok ? '' : 'Keyword is not in the fact text.';
    t.closest('.icon-card').querySelector('.fact').innerHTML = `<span class="badge">${state.fact_types.find((x) => x.factId === d.kw)?.type || ''}</span> ${highlight(f.text, ok ? t.value : '')}`;
  } else if (d.prompt != null) state.icon_prompts.find((x) => x.factId === d.prompt).prompt = t.value;
  else if (d.spec) { state.style_spec[d.spec] = t.value; }
  else if (d.color) state.style_spec.palette[d.color] = t.value.toUpperCase();
  else if (d.ilp != null) state.style_spec.illustration_prompts[+d.ilp] = t.value;
  else if (d.prop && state.canvas) {
    const el = state.canvas.elements.find((x) => x.id === selectedEl);
    if (!el) return;
    if (d.num === 'true') { const v = parseFloat(t.value); if (Number.isNaN(v)) return; el[d.prop] = v; }
    else el[d.prop] = d.prop === 'weight' ? Number(t.value) : t.value;
    state.svg_code = ''; drawCanvas(); drawExport();
  } else return;
  save();
});
document.addEventListener('change', (e) => {
  // Re-render previews that depend on edited values (not on every keystroke, to keep focus).
  const d = e.target.dataset;
  if (d.spec || d.color) render();
});

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#btn-reset').onclick = () => { if (confirm('Start a new project? Unsaved work will be lost.')) { state = blank(); selectedEl = null; save(); render(); } };
$('#btn-export-project').onclick = () => download('system-x-project.json', JSON.stringify(state, null, 2), 'application/json');
$('#file-import').onchange = async (e) => {
  try { state = { ...blank(), ...JSON.parse(await e.target.files[0].text()) }; save(); render(); toast('Project loaded'); }
  catch { toast('Could not read project file', true); }
};
$('#btn-example').onclick = () => {
  state = { ...blank(), source_text: EXAMPLE, intent: 'A one-page explainer for city council members on why to expand protected bike lanes' };
  save(); render();
};

const EXAMPLE = `Riverton's Protected Bike Lane Pilot: Results After Two Years

In 2023 the city of Riverton opened 14 kilometres of protected bike lanes along four downtown corridors. The pilot cost 6.2 million dollars, about 40 percent less than the original estimate because the city reused existing curb lines.

Ridership grew quickly. Daily bike trips on the pilot corridors rose from 1,800 before construction to 5,400 in 2025, a threefold increase. Women made up 38 percent of riders in 2025, up from 24 percent in 2022, which planners take as a sign that riders feel safer.

Safety improved for everyone. Serious injury crashes on the four corridors fell from 31 in the two years before the pilot to 12 in the two years after, a 61 percent drop. Pedestrian injuries fell by 45 percent, as shorter crossing distances slowed turning cars.

Businesses were worried about losing parking, but sales data tell a different story. Retail sales on the corridors grew 9 percent, compared with 4 percent citywide. Only 11 percent of surveyed shoppers had arrived by car and parked on the street itself.

The council must now decide whether to extend the network. The transport department proposes 30 more kilometres by 2028 at an estimated cost of 15 million dollars, which would place 70 percent of residents within 500 metres of a protected lane.`;

render();
