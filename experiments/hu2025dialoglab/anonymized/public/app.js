// Scene Story Studio — frontend. Identifiers r1..r38 follow design.json.

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 8)}`;
const clone = (x) => JSON.parse(JSON.stringify(x));
const OUTCOMES = ['success', 'fail', 'reveal', 'take', 'goto', 'nothing'];

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function status(msg, ms = 3000) {
  const el = $('#status');
  el.textContent = msg;
  if (ms) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, ms);
}

// ---------------------------------------------------------------- state
const library = { r1: [], r2: [] }; // artifact visual * (backgrounds, sprites)

const emptyScene = () => ({ id: uid('sc'), name: 'New scene', backgroundId: null, placements: [] });

let project = {
  title: 'My story',
  r3: [], // selected backgrounds
  r4: [], // selected sprites
  r5: emptyScene(), // current scene layout
  r6: [], // character records for current scene
  r7: [], // object records for current scene
  r8: [], // saved scenes
  r9: { nodes: [], edges: [] }, // story graph
  r10: [], // scene records
};
const r5History = []; // earlier versions of r5 (r5_1, r5_2, ...) for undo
let selectedPlacement = null;
let selectedNode = null;
let linkFrom = null;
let r11 = []; // composed scene prompts

const assetById = (id) => [...library.r1, ...library.r2].find((a) => a.id === id);

let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api('PUT', '/api/project', project).catch((e) => status(e.message)), 400);
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll('nav button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${b.dataset.tab}`));
    if (b.dataset.tab === 'play') renderPlay();
    if (b.dataset.tab === 'review') loadReview();
    if (b.dataset.tab === 'test') loadTest();
  }),
);

// ================================================================ PROCESS 1: BUILD
// [human select] r1*, r2* -> r3*, r4*
function renderLibrary() {
  const el = $('#library');
  const thumb = (a, sel, cls) => `<div class="thumb ${cls} ${sel ? 'selected' : ''}" data-asset="${a.id}" title="${esc(a.name)}"><img src="${esc(a.src)}" alt=""><span>${esc(a.name)}</span></div>`;
  el.innerHTML = `
    <h2>Image library</h2>
    <p class="hint">Click images to add them to (or remove them from) this project.</p>
    <h3>Backgrounds</h3>
    <div class="gallery">${library.r1.map((a) => thumb(a, project.r3.includes(a.id), 'bg')).join('')}</div>
    <h3>Sprites</h3>
    <div class="gallery">${library.r2.map((a) => thumb(a, project.r4.includes(a.id), '')).join('')}</div>
    <h3>Upload your own</h3>
    <div class="row"><select id="up-kind" class="grow"><option value="background">Background</option><option value="sprite">Sprite</option></select></div>
    <input type="file" id="up-file" accept="image/*" style="margin-top:6px">`;
  el.querySelectorAll('.thumb').forEach((t) =>
    t.addEventListener('click', () => {
      const a = assetById(t.dataset.asset);
      const list = a.kind === 'background' ? project.r3 : project.r4;
      const i = list.indexOf(a.id);
      if (i >= 0) list.splice(i, 1); else list.push(a.id);
      persist();
      renderLibrary();
      renderSceneEditor();
    }),
  );
  $('#up-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    try {
      const kind = $('#up-kind').value;
      const asset = await api('POST', '/api/upload', { kind, name: file.name.replace(/\.[^.]+$/, ''), dataUrl });
      (kind === 'background' ? library.r1 : library.r2).push(asset);
      (kind === 'background' ? project.r3 : project.r4).push(asset.id);
      persist();
      renderLibrary();
      renderSceneEditor();
    } catch (err) { status(err.message); }
  });
}

function recordFor(pid) {
  const c = project.r6.find((x) => x.placementId === pid);
  if (c) return { type: 'character', rec: c };
  const o = project.r7.find((x) => x.placementId === pid);
  if (o) return { type: 'object', rec: o };
  return { type: 'decoration', rec: null };
}

// r5 versions: snapshot before every modification
function snapshotR5() {
  r5History.push(clone({ r5: project.r5, r6: project.r6, r7: project.r7 }));
  if (r5History.length > 50) r5History.shift();
}

// [human compose] r3, r4 -> r5 ; [human modify] r5_1 -> r5_2
function renderSceneEditor() {
  const el = $('#scene-editor');
  const s = project.r5;
  const bg = s.backgroundId && assetById(s.backgroundId);
  const inStory = project.r8.some((x) => x.id === s.id);
  el.innerHTML = `
    <div class="row"><h2 class="grow" style="margin:0">Scene composer</h2>
      <button id="undo" class="small" ${r5History.length ? '' : 'disabled'}>Undo</button>
      <button id="new-scene" class="small">New scene</button></div>
    <div class="row" style="margin:8px 0"><label style="margin:0">Scene name</label><input id="scene-name" class="grow" style="width:auto" value="${esc(s.name)}"></div>
    <div class="hint">Background (from your selection):</div>
    <div class="palette">${project.r3.map((id) => { const a = assetById(id); return a ? `<div class="thumb bg ${s.backgroundId === id ? 'selected' : ''}" data-bg="${id}"><img src="${esc(a.src)}"><span>${esc(a.name)}</span></div>` : ''; }).join('') || '<span class="hint">Select backgrounds in the library.</span>'}</div>
    <div class="hint">Sprites — click to place in the scene:</div>
    <div class="palette">${project.r4.map((id) => { const a = assetById(id); return a ? `<div class="thumb" data-sprite="${id}"><img src="${esc(a.src)}"><span>${esc(a.name)}</span></div>` : ''; }).join('') || '<span class="hint">Select sprites in the library.</span>'}</div>
    <div class="stage" id="stage" style="${bg ? `background-image:url('${esc(bg.src)}')` : ''}">
      ${!bg && !s.placements.length ? '<div class="empty">Pick a background and place sprites</div>' : ''}
      ${s.placements.map((p) => { const a = assetById(p.assetId); const r = recordFor(p.id); const tag = r.rec ? r.rec.name : ''; return `<div class="placement ${selectedPlacement === p.id ? 'selected' : ''}" data-pid="${p.id}" style="left:${p.x}%;top:${p.y}%;width:${p.w}%;height:${p.h}%"><img src="${esc(a?.src || '')}">${tag ? `<span class="tag ${r.type}">${esc(tag)}</span>` : ''}<div class="handle"></div></div>`; }).join('')}
    </div>
    <div class="row" style="margin-top:10px">
      <span class="hint grow">Drag to move, drag the orange corner to resize, Delete removes the selected sprite.</span>
      <button id="save-scene" class="primary">${inStory ? 'Update scene in story' : 'Add scene to story'}</button>
    </div>`;

  $('#scene-name').addEventListener('change', (e) => { project.r5.name = e.target.value; persist(); });
  $('#undo').addEventListener('click', () => {
    const prev = r5History.pop();
    if (!prev) return;
    Object.assign(project, prev);
    persist();
    renderSceneEditor(); renderInspector();
  });
  $('#new-scene').addEventListener('click', () => {
    snapshotR5();
    project.r5 = emptyScene(); project.r6 = []; project.r7 = [];
    selectedPlacement = null;
    persist(); renderSceneEditor(); renderInspector();
  });
  el.querySelectorAll('[data-bg]').forEach((t) => t.addEventListener('click', () => {
    snapshotR5(); project.r5.backgroundId = t.dataset.bg; persist(); renderSceneEditor();
  }));
  el.querySelectorAll('[data-sprite]').forEach((t) => t.addEventListener('click', () => {
    snapshotR5();
    const p = { id: uid('p'), assetId: t.dataset.sprite, x: 40 + Math.random() * 10, y: 45, w: 14, h: 26 };
    project.r5.placements.push(p);
    selectedPlacement = p.id;
    persist(); renderSceneEditor(); renderInspector();
  }));
  $('#save-scene').addEventListener('click', saveSceneToStory);
  bindStageDrag($('#stage'));
}

function bindStageDrag(stage) {
  stage.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.placement');
    if (!el) { selectedPlacement = null; renderSceneEditor(); renderInspector(); return; }
    const p = project.r5.placements.find((x) => x.id === el.dataset.pid);
    const resizing = e.target.classList.contains('handle');
    const rect = stage.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, px: p.x, py: p.y, pw: p.w, ph: p.h };
    let moved = false;
    if (selectedPlacement !== p.id) {
      selectedPlacement = p.id;
      stage.querySelectorAll('.placement').forEach((n) => n.classList.toggle('selected', n === el));
      renderInspector();
    }
    el.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const dx = ((ev.clientX - start.x) / rect.width) * 100;
      const dy = ((ev.clientY - start.y) / rect.height) * 100;
      if (!moved) { snapshotR5(); moved = true; }
      if (resizing) { p.w = Math.max(3, start.pw + dx); p.h = Math.max(3, start.ph + dy); }
      else { p.x = Math.min(100 - p.w / 2, Math.max(-p.w / 2, start.px + dx)); p.y = Math.min(100 - p.h / 2, Math.max(-p.h / 2, start.py + dy)); }
      Object.assign(el.style, { left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, height: `${p.h}%` });
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (moved) { persist(); renderSceneEditor(); }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  });
}

document.addEventListener('keydown', (e) => {
  if (!$('#tab-build').classList.contains('active')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPlacement && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    snapshotR5();
    project.r5.placements = project.r5.placements.filter((p) => p.id !== selectedPlacement);
    project.r6 = project.r6.filter((c) => c.placementId !== selectedPlacement);
    project.r7 = project.r7.filter((o) => o.placementId !== selectedPlacement);
    selectedPlacement = null;
    persist(); renderSceneEditor(); renderInspector();
  }
});

// [human specify] -> r6* (characters), r7* (objects)
function renderInspector() {
  const el = $('#inspector');
  const p = project.r5.placements.find((x) => x.id === selectedPlacement);
  if (!p) {
    el.innerHTML = `<h2>Inspector</h2><p class="hint">Select a sprite in the scene to define it as a character (talks to the player) or an object (the player interacts with it through rules you set).</p>
      <h3>In this scene</h3>
      ${project.r6.map((c) => `<span class="chip">🗣 ${esc(c.name)}</span>`).join('')}${project.r7.map((o) => `<span class="chip">🔧 ${esc(o.name)}</span>`).join('') || (project.r6.length ? '' : '<p class="hint">Nothing defined yet.</p>')}`;
    return;
  }
  const { type, rec } = recordFor(p.id);
  const sceneOpts = (sel) => project.r8.map((s) => `<option value="${s.id}" ${sel === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  el.innerHTML = `
    <h2>Inspector — ${esc(assetById(p.assetId)?.name || 'sprite')}</h2>
    <label>This sprite is a…</label>
    <div class="row">${['decoration', 'character', 'object'].map((t) => `<label style="margin:0;color:var(--ink)"><input type="radio" name="ptype" value="${t}" style="width:auto" ${type === t ? 'checked' : ''}> ${t}</label>`).join('')}</div>
    ${type === 'character' ? `
      <label>Name</label><input data-f="name" value="${esc(rec.name)}">
      <label>Persona (who they are, what they know, what they want)</label><textarea data-f="persona" rows="4">${esc(rec.persona)}</textarea>
      <label>Speaking style</label><input data-f="voice" value="${esc(rec.voice)}" placeholder="e.g. gruff, short sentences">` : ''}
    ${type === 'object' ? `
      <label>Name</label><input data-f="name" value="${esc(rec.name)}">
      <label>Description</label><textarea data-f="description" rows="2">${esc(rec.description)}</textarea>
      <h3>Interaction rules</h3>
      <p class="hint">When the player uses a verb on this object, the rule decides the outcome; the narrator only describes it.</p>
      ${rec.interactions.map((i, k) => `<div class="interaction" data-k="${k}">
        <div><label>Verb</label><input data-i="verb" value="${esc(i.verb)}" placeholder="open"></div>
        <div><label>Outcome</label><select data-i="outcome">${OUTCOMES.filter((o) => o !== 'nothing').map((o) => `<option ${i.outcome === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
        ${i.outcome === 'goto' ? `<div class="full"><label>Go to scene</label><select data-i="target"><option value="">—</option>${sceneOpts(i.target)}</select></div>` : ''}
        <div><label>Requires item</label><input data-i="requires" value="${esc(i.requires)}" placeholder="(optional)"></div>
        <div><label>&nbsp;</label><button class="small" data-del="${k}">Remove rule</button></div>
        <div class="full"><label>Note for the narrator</label><input data-i="text" value="${esc(i.text)}" placeholder="what happens"></div>
      </div>`).join('')}
      <button class="small" id="add-rule">+ Add rule</button>` : ''}`;

  el.querySelectorAll('input[name=ptype]').forEach((r) => r.addEventListener('change', () => {
    snapshotR5();
    project.r6 = project.r6.filter((c) => c.placementId !== p.id);
    project.r7 = project.r7.filter((o) => o.placementId !== p.id);
    const name = assetById(p.assetId)?.name || 'Thing';
    if (r.value === 'character') project.r6.push({ placementId: p.id, name, persona: '', voice: '' });
    if (r.value === 'object') project.r7.push({ placementId: p.id, name, description: '', interactions: [{ verb: 'look', outcome: 'success', target: '', requires: '', text: '' }] });
    persist(); renderInspector(); renderSceneEditor();
  }));
  el.querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener('change', () => {
    rec[inp.dataset.f] = inp.value; persist(); renderSceneEditor();
  }));
  el.querySelectorAll('.interaction [data-i]').forEach((inp) => inp.addEventListener('change', () => {
    const i = rec.interactions[inp.closest('.interaction').dataset.k];
    i[inp.dataset.i] = inp.dataset.i === 'verb' ? inp.value.toLowerCase().trim() : inp.value;
    persist();
    if (inp.dataset.i === 'outcome') renderInspector();
  }));
  el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    rec.interactions.splice(Number(b.dataset.del), 1); persist(); renderInspector();
  }));
  $('#add-rule')?.addEventListener('click', () => {
    rec.interactions.push({ verb: '', outcome: 'success', target: '', requires: '', text: '' }); persist(); renderInspector();
  });
}

// [human compose] r5, r6, r7 -> r8* (+ node in r9)
function saveSceneToStory() {
  const s = project.r5;
  if (!s.backgroundId) return status('Pick a background first');
  const ids = new Set(s.placements.map((p) => p.id));
  const scene = { ...clone(s), characters: clone(project.r6.filter((c) => ids.has(c.placementId))), objects: clone(project.r7.filter((o) => ids.has(o.placementId))) };
  const i = project.r8.findIndex((x) => x.id === s.id);
  if (i >= 0) project.r8[i] = scene; else project.r8.push(scene);
  if (!project.r9.nodes.some((n) => n.sceneId === s.id)) {
    const k = project.r9.nodes.length;
    project.r9.nodes.push({ sceneId: s.id, x: 80 + (k % 5) * 130, y: 70 + Math.floor(k / 5) * 110 });
  }
  if (!project.r10.some((r) => r.sceneId === s.id)) project.r10.push({ sceneId: s.id, title: s.name, setting: '', goal: '', mood: '', isStart: project.r10.length === 0, isEnding: false });
  else project.r10.find((r) => r.sceneId === s.id).title ||= s.name;
  selectedNode = s.id;
  persist();
  status(`Scene "${s.name}" saved to story`);
  renderSceneEditor(); renderStory();
}

function loadSceneIntoEditor(id) {
  const sc = project.r8.find((x) => x.id === id);
  if (!sc) return;
  snapshotR5();
  const { characters, objects, ...layout } = clone(sc);
  project.r5 = layout; project.r6 = characters || []; project.r7 = objects || [];
  selectedPlacement = null;
  persist(); renderSceneEditor(); renderInspector();
  $('#scene-editor').scrollIntoView({ behavior: 'smooth' });
}

// [human compose] -> r9 (story graph)
function renderStory() {
  const el = $('#story-graph');
  const nodes = project.r9.nodes.filter((n) => project.r8.some((s) => s.id === n.sceneId));
  const name = (id) => project.r8.find((s) => s.id === id)?.name || id;
  const pos = Object.fromEntries(nodes.map((n) => [n.sceneId, n]));
  const startId = project.r10.find((r) => r.isStart)?.sceneId;
  el.innerHTML = `
    <div class="row"><h2 class="grow" style="margin:0">Story graph</h2>
      <label style="margin:0">Story title</label><input id="story-title" style="width:200px" value="${esc(project.title)}">
      <button id="link-mode" class="small ${linkFrom ? 'warn' : ''}">${linkFrom ? `Linking from "${esc(name(linkFrom))}" — click target` : 'Link scenes'}</button></div>
    <p class="hint">Drag nodes to arrange. Use “Link scenes”, then click a source and a target scene to create a way onward. Double-click a node to edit its layout.</p>
    <svg class="graph-svg" id="graph" viewBox="0 0 700 360">
      <defs><marker id="ga" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#777"/></marker></defs>
      ${project.r9.edges.filter((e) => pos[e.from] && pos[e.to]).map((e) => {
        const a = pos[e.from]; const b = pos[e.to];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const both = project.r9.edges.some((x) => x.from === e.to && x.to === e.from);
        const off = both ? 7 : 0; const nx = (-(b.y - a.y) / d) * off; const ny = ((b.x - a.x) / d) * off;
        const sx = a.x + ((b.x - a.x) / d) * 30 + nx; const sy = a.y + ((b.y - a.y) / d) * 30 + ny;
        const ex = b.x - ((b.x - a.x) / d) * 32 + nx; const ey = b.y - ((b.y - a.y) / d) * 32 + ny;
        return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#777" stroke-width="2" marker-end="url(#ga)"/><text x="${(a.x + b.x) / 2 + nx * 2.2}" y="${(a.y + b.y) / 2 + ny * 2.2 + 3}" font-size="10" text-anchor="middle" fill="#555">${esc(e.label)}</text>`;
      }).join('')}
      ${nodes.map((n) => { const sc = project.r8.find((s) => s.id === n.sceneId); const bg = assetById(sc.backgroundId); const rec = project.r10.find((r) => r.sceneId === n.sceneId) || {};
        return `<g class="node ${selectedNode === n.sceneId ? 'sel' : ''}" data-node="${n.sceneId}">
          <clipPath id="c-${n.sceneId}"><circle cx="${n.x}" cy="${n.y}" r="28"/></clipPath>
          <image href="${esc(bg?.src || '')}" x="${n.x - 40}" y="${n.y - 28}" width="80" height="56" clip-path="url(#c-${n.sceneId})" preserveAspectRatio="xMidYMid slice"/>
          <circle cx="${n.x}" cy="${n.y}" r="28" fill="transparent" stroke="${n.sceneId === startId ? '#111' : '#999'}" stroke-width="${n.sceneId === startId ? 3 : 2}" ${rec.isEnding ? 'stroke-dasharray="4 3"' : ''}/>
          <text x="${n.x}" y="${n.y + 44}" text-anchor="middle" font-size="12">${esc(name(n.sceneId))}${n.sceneId === startId ? ' ▶' : ''}${rec.isEnding ? ' ■' : ''}</text></g>`; }).join('')}
      ${nodes.length ? '' : '<text x="350" y="180" text-anchor="middle" fill="#888">Add scenes to the story to see them here</text>'}
    </svg>
    <h3>Ways onward</h3>
    ${project.r9.edges.map((e) => `<div class="row" data-edge="${e.id}"><span>${esc(name(e.from))} → ${esc(name(e.to))}</span><input class="grow" style="width:auto" data-elabel value="${esc(e.label)}" placeholder="label shown to the player"><button class="small" data-edel>✕</button></div>`).join('') || '<p class="hint">No links yet.</p>'}`;

  $('#story-title').addEventListener('change', (e) => { project.title = e.target.value; persist(); });
  $('#link-mode').addEventListener('click', () => { linkFrom = linkFrom ? null : selectedNode || '__pick__'; renderStory(); });
  el.querySelectorAll('[data-edge]').forEach((row) => {
    const edge = project.r9.edges.find((e) => e.id === row.dataset.edge);
    row.querySelector('[data-elabel]').addEventListener('change', (e) => { edge.label = e.target.value; persist(); renderStory(); });
    row.querySelector('[data-edel]').addEventListener('click', () => { project.r9.edges = project.r9.edges.filter((e) => e !== edge); persist(); renderStory(); });
  });

  const svg = $('#graph');
  const toSvg = (ev) => { const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
  svg.querySelectorAll('.node').forEach((g) => {
    const id = g.dataset.node;
    g.addEventListener('dblclick', () => loadSceneIntoEditor(id));
    g.addEventListener('pointerdown', (ev) => {
      if (linkFrom) {
        if (linkFrom === '__pick__') { linkFrom = id; renderStory(); return; }
        if (linkFrom !== id && !project.r9.edges.some((e) => e.from === linkFrom && e.to === id)) {
          project.r9.edges.push({ id: uid('e'), from: linkFrom, to: id, label: `Go to ${name(id)}` });
        }
        linkFrom = null; persist(); renderStory(); renderRecords(); return;
      }
      selectedNode = id;
      const n = project.r9.nodes.find((x) => x.sceneId === id);
      const p0 = toSvg(ev); const o = { x: n.x, y: n.y };
      g.setPointerCapture(ev.pointerId);
      const move = (e2) => { const p = toSvg(e2); n.x = Math.max(30, Math.min(670, o.x + p.x - p0.x)); n.y = Math.max(30, Math.min(320, o.y + p.y - p0.y)); g.setAttribute('transform', `translate(${n.x - o.x},${n.y - o.y})`); };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); persist(); renderStory(); renderRecords(); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
    });
  });
  renderRecords();
}

// [human specify] -> r10* ; [tool_1 compose] -> r11*, r12
function renderRecords() {
  const el = $('#scene-records');
  const sc = project.r8.find((s) => s.id === selectedNode);
  const rec = sc && project.r10.find((r) => r.sceneId === sc.id);
  el.innerHTML = `
    <h2>Scene details${sc ? ` — ${esc(sc.name)}` : ''}</h2>
    ${rec ? `
      <label>Title shown to players</label><input data-r="title" value="${esc(rec.title)}">
      <label>Setting (what the narrator should know)</label><textarea data-r="setting" rows="3">${esc(rec.setting)}</textarea>
      <label>Player goal in this scene</label><input data-r="goal" value="${esc(rec.goal)}">
      <label>Mood</label><input data-r="mood" value="${esc(rec.mood)}" placeholder="eerie, cosy, tense…">
      <div class="row" style="margin-top:8px">
        <label style="margin:0;color:var(--ink)"><input type="checkbox" data-r="isStart" style="width:auto" ${rec.isStart ? 'checked' : ''}> Start scene</label>
        <label style="margin:0;color:var(--ink)"><input type="checkbox" data-r="isEnding" style="width:auto" ${rec.isEnding ? 'checked' : ''}> Ending</label>
        <span class="grow"></span>
        <button class="small" id="edit-layout">Edit layout</button>
        <button class="small" id="remove-scene">Remove</button>
      </div>` : '<p class="hint">Select a scene in the graph.</p>'}
    <h3>Compile</h3>
    <div class="row"><button id="compose-prompts" class="small">Compose narrator prompts</button><button id="compile" class="primary">Compile game</button></div>
    <div id="compile-out"></div>
    ${r11.length ? `<h3>Narrator prompts (generated from your scene details)</h3>${r11.map((p) => `<pre class="prompt">${esc(p.text)}</pre>`).join('')}` : ''}`;
  if (rec) {
    el.querySelectorAll('[data-r]').forEach((inp) => inp.addEventListener('change', () => {
      const k = inp.dataset.r;
      if (inp.type === 'checkbox') {
        if (k === 'isStart' && inp.checked) project.r10.forEach((r) => (r.isStart = false));
        rec[k] = inp.checked;
      } else rec[k] = inp.value;
      persist(); renderStory();
    }));
    $('#edit-layout').addEventListener('click', () => loadSceneIntoEditor(sc.id));
    $('#remove-scene').addEventListener('click', () => {
      if (!confirm(`Remove scene "${sc.name}" from the story?`)) return;
      project.r8 = project.r8.filter((s) => s.id !== sc.id);
      project.r9.nodes = project.r9.nodes.filter((n) => n.sceneId !== sc.id);
      project.r9.edges = project.r9.edges.filter((e) => e.from !== sc.id && e.to !== sc.id);
      project.r10 = project.r10.filter((r) => r.sceneId !== sc.id);
      selectedNode = null; persist(); renderStory();
    });
  }
  $('#compose-prompts').addEventListener('click', async () => {
    r11 = await api('POST', '/api/compose/prompts', { project });
    renderRecords();
  });
  $('#compile').addEventListener('click', async () => {
    try {
      const pkg = await api('POST', '/api/compile', { project });
      r11 = pkg.scenes.map((s) => ({ sceneId: s.id, text: s.prompt }));
      renderRecords();
      $('#compile-out').innerHTML = `<p class="hint">Compiled “${esc(pkg.title)}”: ${pkg.scenes.length} scenes, start “${esc(pkg.scenes.find((s) => s.id === pkg.startSceneId)?.title)}”. Go to Play or Test.</p>`;
      play.session = null;
      status('Game compiled');
    } catch (e) { $('#compile-out').innerHTML = `<p class="error-box">${esc(e.message)}</p>`; }
  });
}

// ================================================================ PROCESSES 2–5: PLAY
const play = { pkg: null, session: null, busy: null, talk: null, audio: true, menu: null, error: null };

// [tool_3 translate] r15 -> r16 (speech)
function speak(text) {
  if (!play.audio || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 0.98;
  speechSynthesis.speak(u);
}

async function renderPlay() {
  play.pkg = await api('GET', '/api/package');
  if (!play.session) {
    const sessions = await api('GET', '/api/sessions');
    const last = sessions.find((s) => !s.ended && s.packageCompiledAt === play.pkg?.compiledAt);
    if (last) play.session = last;
  }
  drawPlay();
  if (play.session?.needsNarration && !play.busy) narrate();
}

function drawPlay() {
  const stageEl = $('#play-stage');
  const side = $('#play-side');
  const pkg = play.pkg;
  if (!pkg) {
    stageEl.innerHTML = '<h2>Play</h2><p class="hint">Compile a game in Build first.</p>';
    side.innerHTML = '';
    return;
  }
  const s = play.session;
  if (!s) {
    stageEl.innerHTML = `<h2>${esc(pkg.title)}</h2><p class="hint">${pkg.scenes.length} scenes. Compiled ${new Date(pkg.compiledAt).toLocaleString()}.</p><button class="primary" id="start">Start a new game</button>`;
    side.innerHTML = '';
    $('#start').addEventListener('click', startGame);
    return;
  }
  const scene = pkg.scenes.find((x) => x.id === s.sceneId);
  const kind = (pid) => (scene.characters.some((c) => c.id === pid) ? 'character' : scene.objects.some((o) => o.id === pid) ? 'object' : '');
  const nameOf = (pid) => scene.characters.find((c) => c.id === pid)?.name || scene.objects.find((o) => o.id === pid)?.name || '';
  const busy = !!play.busy;
  stageEl.innerHTML = `
    <div class="row"><h2 class="grow" style="margin:0">${esc(pkg.title)} — ${esc(scene.title)}</h2>
      <label style="margin:0;color:var(--ink)"><input type="checkbox" id="audio" style="width:auto" ${play.audio ? 'checked' : ''}> Voice narration</label>
      <button class="small" id="restart">New game</button></div>
    <div class="stage play-stage" id="pstage" style="margin-top:8px;background-image:url('${esc(scene.background || '')}')">
      ${scene.placements.map((p) => `<div class="placement ${kind(p.id)}" data-pid="${p.id}" style="left:${p.x}%;top:${p.y}%;width:${p.w}%;height:${p.h}%" title="${esc(nameOf(p.id))}"><img src="${esc(p.src || '')}">${nameOf(p.id) ? `<span class="tag ${kind(p.id)}">${esc(nameOf(p.id))}</span>` : ''}</div>`).join('')}
    </div>
    <p class="hint">Click a character to talk, click an object to interact.</p>
    <div class="exits row">${scene.exits.map((e) => `<button data-exit="${e.to}" ${busy || s.ended ? 'disabled' : ''}>➜ ${esc(e.label)}</button>`).join('')}</div>
    ${s.ended ? '<div class="ended">The story has reached an ending. Start a new game to play again, or review this session.</div>' : ''}
    <h3>Inventory</h3><div>${s.inventory.map((i) => `<span class="chip">${esc(i)}</span>`).join('') || '<span class="hint">empty</span>'}</div>`;

  const lastNarr = [...s.transcript].reverse().find((l) => l.kind === 'narration');
  side.innerHTML = `
    <h2>Story so far</h2>
    <div class="transcript" id="transcript">
      ${s.transcript.map((l) => `<div class="line ${l.kind}">${l.kind === 'system' ? esc(l.text) : `<span class="who">${esc(l.speaker)}${l.meta?.to ? ` → ${esc(l.meta.to)}` : ''}</span>${esc(l.text)}`}${l.id === lastNarr?.id && !busy ? ` <button class="small" id="regen-narr" title="Generate this narration again">↻</button> <button class="small" id="replay" title="Read aloud">🔊</button>` : ''}</div>`).join('')}
      ${play.busy ? `<div class="loading">${esc(play.busy)}</div>` : ''}
    </div>
    ${play.error ? `<p class="error-box">${esc(play.error)} <button class="small" id="retry">Retry</button></p>` : ''}
    ${play.talk ? drawTalk(scene) : ''}
    <h3>Write your own line</h3>
    <div class="row"><input id="write" class="grow" style="width:auto" placeholder="I look around carefully…" ${busy ? 'disabled' : ''}><button id="write-btn" ${busy ? 'disabled' : ''}>Add</button></div>`;
  const tr = $('#transcript'); tr.scrollTop = tr.scrollHeight;

  $('#audio').addEventListener('change', (e) => { play.audio = e.target.checked; if (!play.audio) speechSynthesis?.cancel(); });
  $('#restart').addEventListener('click', startGame);
  $('#retry')?.addEventListener('click', () => { const f = play.retry; play.error = null; f?.(); });
  $('#regen-narr')?.addEventListener('click', () => narrate(lastNarr.id));
  $('#replay')?.addEventListener('click', () => speak(lastNarr.text));
  stageEl.querySelectorAll('[data-exit]').forEach((b) => b.addEventListener('click', () => interact({ exitTo: b.dataset.exit })));
  // Process 3: [human specify] r17 -> [tool_2 compose] r13
  const write = async () => {
    const text = $('#write').value.trim();
    if (!text) return;
    try { play.session = (await api('POST', '/api/play/write', { sessionId: s.id, text })).session; drawPlay(); } catch (e) { status(e.message); }
  };
  $('#write-btn').addEventListener('click', write);
  $('#write').addEventListener('keydown', (e) => { if (e.key === 'Enter') write(); });

  $('#pstage').addEventListener('click', (e) => {
    const el = e.target.closest('.placement');
    closeMenu();
    if (!el || busy || s.ended) return;
    const pid = el.dataset.pid;
    const ch = scene.characters.find((c) => c.id === pid);
    if (ch) return openTalk(ch);
    const obj = scene.objects.find((o) => o.id === pid);
    if (obj) openVerbMenu(obj, e);
  });
  if (play.talk) bindTalk(scene);
}

async function startGame() {
  try {
    play.talk = null; play.error = null;
    play.session = (await api('POST', '/api/play/start')).session; // tool_2 execute -> r13
    drawPlay();
    narrate();
  } catch (e) { status(e.message); }
}

// Process 2: [tool_2 compose] r14 -> [model generate]~ r15 -> [tool_3 translate] r16 -> [tool_2 compose] r13
async function narrate(replaceLineId) {
  play.busy = 'The narrator is describing the scene…'; play.error = null; drawPlay();
  try {
    const out = await api('POST', '/api/play/narrate', { sessionId: play.session.id, replaceLineId });
    play.session = out.session;
    speak(out.line.text);
  } catch (e) { play.error = e.message; play.retry = () => narrate(replaceLineId); }
  play.busy = null; drawPlay();
}

// Process 5: [human specify] r25 -> [tool_2 select] r26 -> r27 -> [model generate]~ r28 -> compose
function openVerbMenu(obj, ev) {
  closeMenu();
  const verbs = [...new Set([...obj.interactions.map((i) => i.verb), 'look', 'take', 'use'])].filter(Boolean);
  const menu = document.createElement('div');
  menu.className = 'verb-menu';
  const stage = $('#pstage');
  const r = stage.getBoundingClientRect();
  menu.style.left = `${ev.clientX - r.left}px`;
  menu.style.top = `${ev.clientY - r.top}px`;
  menu.innerHTML = `<strong style="font-size:12px">${esc(obj.name)}</strong>${verbs.map((v) => `<button class="small" data-verb="${esc(v)}">${esc(v)}</button>`).join('')}<input placeholder="other verb…" style="font-size:12px">`;
  stage.appendChild(menu);
  play.menu = menu;
  menu.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('[data-verb]'); if (b) { closeMenu(); interact({ objectId: obj.id, verb: b.dataset.verb }); } });
  const inp = menu.querySelector('input');
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inp.value.trim()) { closeMenu(); interact({ objectId: obj.id, verb: inp.value.trim() }); } });
}
function closeMenu() { play.menu?.remove(); play.menu = null; }

async function interact(r25) {
  play.busy = 'Something happens…'; play.error = null; play.talk = null; drawPlay();
  try {
    const out = await api('POST', '/api/play/interact', { sessionId: play.session.id, ...r25 });
    play.session = out.session;
    const last = [...out.session.transcript].reverse().find((l) => l.kind === 'narration');
    if (last) speak(last.text);
    play.busy = null;
    if (out.moved) { drawPlay(); return narrate(); } // entering a new scene triggers process 2
  } catch (e) { play.error = e.message; play.retry = () => interact(r25); }
  play.busy = null; drawPlay();
}

// Process 4: [human specify] r18 -> r19 -> [model generate]~ r20* -> [human select] r21 -> r22 -> r23 -> [model generate]~ r24 -> compose
function openTalk(character) {
  play.talk = { character, options: null, loading: true };
  drawPlay();
  loadOptions();
}
async function loadOptions() {
  const t = play.talk;
  t.loading = true; t.options = null; t.error = null; drawPlay();
  try {
    const out = await api('POST', '/api/play/talk/options', { sessionId: play.session.id, characterId: t.character.id });
    if (play.talk === t) t.options = out.options;
  } catch (e) { t.error = e.message; }
  t.loading = false; drawPlay();
}
function drawTalk() {
  const t = play.talk;
  return `<h3>Talking to ${esc(t.character.name)}</h3>
    ${t.loading ? '<div class="loading">Thinking of things you could say…</div>' : ''}
    ${t.error ? `<p class="error-box">${esc(t.error)}</p>` : ''}
    ${t.replying ? `<div class="loading">${esc(t.character.name)} is replying…</div>` : ''}
    <div class="options">${(t.options || []).map((o, i) => `<button data-opt="${i}" ${t.replying ? 'disabled' : ''}>“${esc(o)}”</button>`).join('')}</div>
    <div class="row"><button class="small" id="more-opts" ${t.loading || t.replying ? 'disabled' : ''}>↻ Other options</button><button class="small" id="end-talk">End conversation</button></div>`;
}
function bindTalk() {
  const t = play.talk;
  document.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', async () => {
    const r21 = t.options[Number(b.dataset.opt)];
    t.replying = true; drawPlay();
    try {
      const out = await api('POST', '/api/play/talk/say', { sessionId: play.session.id, characterId: t.character.id, line: r21 });
      play.session = out.session;
      t.replying = false;
      drawPlay();
      if (play.talk === t) loadOptions(); // loop: continue the conversation with r22 kept
    } catch (e) { t.replying = false; t.error = e.message; drawPlay(); }
  }));
  $('#more-opts')?.addEventListener('click', loadOptions);
  $('#end-talk')?.addEventListener('click', () => { play.talk = null; drawPlay(); });
}

// ================================================================ PROCESSES 6–7: REVIEW
const review = { sessions: [], selected: new Set(), result: null, answer: null, busy: false };
const key = (sid, lid) => `${sid}::${lid}`;

async function loadReview() {
  review.sessions = await api('GET', '/api/sessions');
  drawReview();
}

// [human select] r13 + r29* -> r30*
function drawReview() {
  const el = $('#review-sessions');
  el.innerHTML = `<h2>Play transcripts</h2>
    <p class="hint">The most recent session is the current transcript; older ones are kept for comparison. Tick passages to analyse.</p>
    <div class="row"><button class="small" id="clear-sel">Clear selection (${review.selected.size})</button></div>
    ${review.sessions.map((s, i) => `<details class="session" ${i === 0 ? 'open' : ''}>
      <summary>${i === 0 ? '<b>Current</b> · ' : ''}${esc(s.title)} · ${new Date(s.startedAt).toLocaleString()} · ${s.transcript.length} lines${s.ended ? ' · ended' : ''}
        <button class="small" data-all="${s.id}">select all</button></summary>
      ${s.transcript.filter((l) => l.kind !== 'system').map((l) => { const k = key(s.id, l.id); return `<label class="pline ${review.selected.has(k) ? 'checked' : ''}" style="color:var(--ink)"><input type="checkbox" data-k="${k}" ${review.selected.has(k) ? 'checked' : ''}><span><b>${esc(l.speaker)}</b> <span class="hint">(${l.kind})</span> ${esc(l.text)}</span></label>`; }).join('')}
    </details>`).join('') || '<p class="hint">No sessions yet — play a game first.</p>'}`;
  el.querySelectorAll('[data-k]').forEach((c) => c.addEventListener('change', () => {
    if (c.checked) review.selected.add(c.dataset.k); else review.selected.delete(c.dataset.k);
    c.closest('.pline').classList.toggle('checked', c.checked);
    $('#clear-sel').textContent = `Clear selection (${review.selected.size})`;
    drawResults();
  }));
  el.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault();
    const s = review.sessions.find((x) => x.id === b.dataset.all);
    s.transcript.filter((l) => l.kind !== 'system').forEach((l) => review.selected.add(key(s.id, l.id)));
    drawReview();
  }));
  $('#clear-sel').addEventListener('click', () => { review.selected.clear(); review.result = null; review.answer = null; drawReview(); });
  drawResults();
}

const passageRefs = () => [...review.selected].map((k) => { const [sessionId, lineId] = k.split('::'); return { sessionId, lineId }; });

// [tool_4 extract] r31* -> [tool_4 evaluate] r32 -> [tool_4 translate] r33 ; process 7
function drawResults() {
  const el = $('#review-results');
  const r = review.result;
  el.innerHTML = `<h2>Analysis</h2>
    <button class="primary" id="analyze" ${review.selected.size ? '' : 'disabled'}>Analyse ${review.selected.size} selected passage${review.selected.size === 1 ? '' : 's'}</button>
    ${r ? `
      <div class="stats" style="margin-top:10px">
        <div class="stat"><b>${r.stats.passages}</b><span>passages</span></div>
        <div class="stat"><b>${r.stats.sessions}</b><span>sessions</span></div>
        <div class="stat"><b>${r.stats.avgWords}</b><span>avg. words</span></div>
        <div class="stat"><b>${r.stats.questions}</b><span>questions asked</span></div>
        <div class="stat"><b>${r.stats.avgSentiment}</b><span>avg. sentiment (−/+)</span></div>
        <div class="stat"><b>${r.stats.totalWords}</b><span>total words</span></div>
      </div>
      <div style="margin-top:10px">${r.chart}</div>
      <details><summary class="hint">Per-passage labels</summary>
        <table class="labels"><tr><th>speaker</th><th>kind</th><th>words</th><th>?</th><th>sentiment</th></tr>
        ${r.labels.map((l) => `<tr><td>${esc(l.speaker)}</td><td>${esc(l.kind)}</td><td>${l.words}</td><td>${l.questions}</td><td>${l.sentiment}</td></tr>`).join('')}</table></details>
      <h3>Ask about these passages</h3>
      <textarea id="question" rows="2" placeholder="Where do players seem confused? Which character feels flat?">${esc(review.question || '')}</textarea>
      <div class="row" style="margin-top:6px"><button class="primary" id="ask" ${review.busy ? 'disabled' : ''}>Ask</button>${review.answer ? `<button class="small" id="reask" ${review.busy ? 'disabled' : ''}>↻ Regenerate</button>` : ''}</div>
      ${review.busy ? '<div class="loading">Analysing…</div>' : ''}
      ${review.error ? `<p class="error-box">${esc(review.error)}</p>` : ''}
      ${review.answer ? `<div class="answer" style="margin-top:8px">${esc(review.answer)}</div>` : ''}` : ''}`;
  $('#analyze').addEventListener('click', async () => {
    try { review.result = await api('POST', '/api/review/analyze', { passages: passageRefs() }); review.answer = null; drawResults(); } catch (e) { status(e.message); }
  });
  const ask = async () => {
    review.question = $('#question').value.trim();
    if (!review.question) return;
    review.busy = true; review.error = null; drawResults();
    try { review.answer = (await api('POST', '/api/review/ask', { passages: passageRefs(), stats: review.result.stats, question: review.question })).answer; } catch (e) { review.error = e.message; }
    review.busy = false; drawResults();
  };
  $('#ask')?.addEventListener('click', ask);
  $('#reask')?.addEventListener('click', ask);
}

// ================================================================ PROCESS 8: TEST
// [tool_2 execute] r36 -> [tool_4 evaluate] r37 -> [tool_4 translate] r38 -> [human modify] r12
async function loadTest() {
  const pkg = await api('GET', '/api/package');
  const res = $('#test-results');
  const ed = $('#test-editor');
  if (!pkg) { res.innerHTML = '<h2>Test</h2><p class="hint">Compile a game in Build first.</p>'; ed.innerHTML = ''; return; }
  res.innerHTML = '<h2>Automated playtest</h2><div class="loading">Running…</div>';
  ed.innerHTML = `<h2>Game package</h2>
    <p class="hint">Fix problems directly in the compiled package, then save to re-run the playtest. Note: compiling again from Build replaces these edits.</p>
    <textarea class="json" id="pkg-json">${esc(JSON.stringify(pkg, null, 2))}</textarea>
    <div class="row" style="margin-top:6px"><button class="primary" id="save-pkg">Save & re-test</button><span id="pkg-err" class="error-box grow"></span></div>`;
  $('#save-pkg').addEventListener('click', async () => {
    let parsed;
    try { parsed = JSON.parse($('#pkg-json').value); } catch (e) { $('#pkg-err').textContent = `Invalid JSON: ${e.message}`; return; }
    try { await api('PUT', '/api/package', { package: parsed }); play.session = null; status('Package saved'); loadTest(); } catch (e) { $('#pkg-err').textContent = e.message; }
  });
  try {
    const out = await api('POST', '/api/test');
    const ev = out.evaluation;
    res.innerHTML = `<h2>Automated playtest</h2>
      <div class="stats"><div class="stat"><b>${ev.reachable}/${ev.scenes}</b><span>scenes reachable</span></div><div class="stat"><b>${ev.endingsReachable}</b><span>endings reachable</span></div><div class="stat"><b style="color:${ev.errors ? 'var(--err)' : 'var(--ok)'}">${ev.errors}</b><span>errors · ${ev.warnings} warnings</span></div></div>
      <div style="margin-top:10px;overflow:auto">${out.graph}</div>
      <h3>Issues</h3>
      ${ev.issues.map((i) => `<div class="issue ${i.severity}"><b>${esc(i.scene)}</b>: ${esc(i.text)}</div>`).join('') || '<p class="hint">No issues found.</p>'}
      <details style="margin-top:10px"><summary class="hint">Playtest trace</summary><pre class="prompt">${esc(out.trace)}</pre></details>`;
  } catch (e) { res.innerHTML = `<h2>Automated playtest</h2><p class="error-box">${esc(e.message)}</p>`; }
}

// ================================================================ boot
async function boot() {
  const lib = await api('GET', '/api/library');
  library.r1 = [...lib.r1, ...lib.uploads.filter((u) => u.kind === 'background')];
  library.r2 = [...lib.r2, ...lib.uploads.filter((u) => u.kind === 'sprite')];
  const saved = await api('GET', '/api/project');
  if (saved && saved.r5) project = { ...project, ...saved };
  selectedNode = project.r8[0]?.id || null;
  renderLibrary();
  renderSceneEditor();
  renderInspector();
  renderStory();
}
boot().catch((e) => status(e.message, 0));
