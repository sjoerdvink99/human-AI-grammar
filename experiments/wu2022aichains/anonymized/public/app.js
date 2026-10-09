// System X frontend. State is named after the design's identifiers (r1…r27, without version);
// versioned identifiers keep their history in *_versions arrays where a later step compares them.

const STORE = 'systemx-state-v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);

const SAMPLE_MAP = {
  nodes: [
    { id: 'n1', label: 'Photosynthesis', x: 220, y: 60 },
    { id: 'n2', label: 'Sunlight', x: 80, y: 180 },
    { id: 'n3', label: 'Chlorophyll', x: 230, y: 200 },
    { id: 'n4', label: 'Glucose', x: 380, y: 180 },
    { id: 'n5', label: 'Oxygen', x: 380, y: 300 },
  ],
  edges: [
    { source: 'n2', target: 'n1', label: 'powers' },
    { source: 'n3', target: 'n2', label: 'absorbs' },
    { source: 'n1', target: 'n4', label: 'produces' },
    { source: 'n1', target: 'n5', label: 'releases' },
  ],
};
const SAMPLE_DOC = `Photosynthesis is the process by which green plants convert light energy into chemical energy. Chlorophyll, the green pigment in chloroplasts, absorbs mostly red and blue wavelengths of sunlight. The absorbed energy splits water molecules, which releases oxygen as a by-product into the atmosphere. In the Calvin cycle, carbon dioxide is fixed and, using ATP and NADPH from the light reactions, converted into glucose. Plants use this glucose for energy and as a building block for cellulose. Nearly all oxygen in Earth's atmosphere originates from photosynthesis.`;

function initialState() {
  return {
    tab: 'map',
    map: {
      r1: structuredClone(SAMPLE_MAP), r1_version: 1, r1_log: [], r1_at_extract: null,
      r2: SAMPLE_DOC, r3: [], r4: [], r4_version: 1, r4_dirty: false,
      r5_versions: [], r5_view: 0,
      r6: 'Rewrite for curious 10-year-olds: short sentences, one everyday analogy per paragraph.', r6_version: 1,
      r7: [], r8: '', selNodes: [],
    },
    outline: { r9: 'A short guide to starting a vegetable garden on a balcony', r10: [], r11: [], r12: [], targetLanguage: 'Spanish' },
    brainstorm: { r13: 'How might a small public library attract more teenagers?', r14: [], r15: [] },
    code: {
      r16_versions: ['function average(nums) {\n  let total = 0;\n  for (let i = 0; i <= nums.length; i++) {\n    total += nums[i];\n  }\n  return total / nums.length;\n}'],
      r16_view: 0,
      r17: ['Return the arithmetic mean of an array of numbers', 'Return 0 for an empty array', 'Throw a TypeError if any element is not a number'],
      r18: '', r19: null, r20: '',
    },
    editor: {
      r21: 'Remote work has changed how teams communicate. Meetings that once happened in hallways now require calendar invites, and quick questions have become chat threads.\n\nYet many teams report feeling more productive than before.',
      r22: '', r23: [], r24: '', r24_index: -1, rounds: [],
      r25: '', r26: [], r27: '',
    },
    status: {}, // stepKey -> 'running' | 'done' | 'error'
    errors: {}, // process -> message
  };
}

let state = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && s.map) { s.status = {}; return s; } } catch {}
  return initialState();
}
const save = () => localStorage.setItem(STORE, JSON.stringify({ ...state, status: {} }));

// ---------- model step client
async function step(name, body) {
  const r = await fetch('/api/step/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: 'Bad response from server' }));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j.result;
}

/** Run a chain of steps for a process, tracking per-step status for loading states. */
async function runChain(proc, steps) {
  state.errors[proc] = '';
  for (const [key] of steps) delete state.status[key];
  for (const [key, fn] of steps) {
    state.status[key] = 'running'; render();
    try { await fn(); state.status[key] = 'done'; save(); }
    catch (e) { state.status[key] = 'error'; state.errors[proc] = `${key}: ${e.message}`; render(); return false; }
  }
  render(); return true;
}
const busy = () => Object.values(state.status).includes('running');
function stepPills(keys) {
  return `<div class="steps">${keys.map(([k, label]) => `<span class="step ${state.status[k] || ''}">${esc(label)}</span>`).join('')}</div>`;
}
const errBox = proc => state.errors[proc] ? `<div class="error-msg">${esc(state.errors[proc])}</div>` : '';

// =========================================================== Map → Article (P1–P4)
const P1 = [['p1.extract', 'model extract → r3*'], ['p1.generate', 'model generate → r4*'], ['p1.compose', 'model compose → r5']];
const P2 = [['p2.compose', 'model compose → r5′']];
const P3 = [['p3.generate', 'model generate → r7*'], ['p3.compose', 'model compose → r8']];

async function runP1() {
  const m = state.map;
  await runChain('p1', [
    ['p1.extract', async () => { m.r3 = await step('extractKeyPoints', { r1: m.r1, r2: m.r2 }); m.r1_at_extract = m.r1_version; m.r4 = []; m.r7 = []; m.r8 = ''; }],
    ['p1.generate', async () => { m.r4 = await step('generatePassages', { r1: m.r1, r3: m.r3 }); m.r4_version = 1; m.r4_dirty = false; }],
    ['p1.compose', async () => {
      const text = await step('composeArticle', { r1: m.r1, r3: m.r3, passages: m.r4 });
      m.r5_versions = [{ text, from: 'P1 · r4_1' }]; m.r5_view = 0;
    }],
  ]);
}
async function runP2() { // human has modified r4 → compose again; keep earlier r5 versions for comparison
  const m = state.map;
  await runChain('p2', [['p2.compose', async () => {
    const text = await step('composeArticle', { r1: m.r1, r3: m.r3, passages: m.r4 });
    m.r5_versions.push({ text, from: `P2 · r4_${m.r4_version}` }); m.r5_view = m.r5_versions.length - 1; m.r4_dirty = false;
  }]]);
}
async function runP3() {
  const m = state.map;
  await runChain('p3', [
    ['p3.generate', async () => { m.r7 = await step('generateAltPassages', { r1: m.r1, r3: m.r3, r6: m.r6 }); }],
    // compose sees only r1 + r3* + r7* (r6 is not in the preceding state)
    ['p3.compose', async () => { m.r8 = await step('composeArticle', { r1: m.r1, r3: m.r3, passages: m.r7 }); }],
  ]);
}

// P4: [human modify] r1 → r1_2 (graph editing)
function editMap(desc, fn) {
  const m = state.map; fn(m.r1); m.r1_version += 1; m.r1_log.unshift(`r1_${m.r1_version}: ${desc}`); m.r1_log = m.r1_log.slice(0, 20);
  save(); render();
}

function graphSvg(g, sel) {
  const pos = Object.fromEntries(g.nodes.map(n => [n.id, n]));
  const w = n => Math.max(70, n.label.length * 7.4 + 20);
  const edges = g.edges.filter(e => pos[e.source] && pos[e.target]).map((e, i) => {
    const a = pos[e.source], b = pos[e.target];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" marker-end="url(#arrow)"/>
      <text class="elabel" x="${mx}" y="${my - 4}" text-anchor="middle" data-edge="${i}"><title>Click to delete this relation</title>${esc(e.label)}</text>`;
  }).join('');
  const nodes = g.nodes.map(n => `<g class="node ${sel.includes(n.id) ? 'sel' : ''}" data-node="${n.id}" transform="translate(${n.x},${n.y})">
      <rect x="${-w(n) / 2}" y="-14" width="${w(n)}" height="28"/><text text-anchor="middle" y="4">${esc(n.label)}</text></g>`).join('');
  return `<svg class="graph" id="graph" viewBox="0 0 460 380">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#9aa3b2"/></marker></defs>
    ${edges}${nodes}</svg>`;
}

function renderMap() {
  const m = state.map; const sel = m.selNodes;
  const selLabels = sel.map(id => m.r1.nodes.find(n => n.id === id)?.label).filter(Boolean);
  const stale = m.r3.length && m.r1_at_extract !== m.r1_version;
  const r5 = m.r5_versions[m.r5_view];
  $('#tab-map').innerHTML = `
  <div class="grid2">
    <div>
      <div class="panel">
        <h2>Concept map <span class="rid">r1_${m.r1_version} · artifact graph</span></h2>
        <p class="hint">Drag concepts to arrange. Click to select; shift-click a second concept to relate them. Click a relation label to delete it.</p>
        ${graphSvg(m.r1, sel)}
        <div class="row"><input type="text" id="newNode" placeholder="New concept…"/><button class="btn secondary" id="addNode">Add concept</button></div>
        ${sel.length === 1 ? `<div class="row"><input type="text" id="renameNode" value="${esc(selLabels[0])}"/><button class="ghost" id="doRename">Rename</button><button class="ghost" id="delNode">Delete “${esc(selLabels[0])}”</button></div>` : ''}
        ${sel.length === 2 ? `<div class="row"><span class="muted">${esc(selLabels[0])} →</span><input type="text" id="edgeLabel" placeholder="relation, e.g. causes"/><span class="muted">→ ${esc(selLabels[1])}</span><button class="btn secondary" id="addEdge">Relate</button></div>` : ''}
        ${m.r1_log.length ? `<details><summary class="hint">Map edit history (${m.r1_log.length})</summary><ul class="history">${m.r1_log.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
      </div>
      <div class="panel">
        <h2>Source document <span class="rid">r2 · artifact language</span></h2>
        <textarea id="r2" rows="9">${esc(m.r2)}</textarea>
        <div class="row"><button class="btn" id="runP1" ${busy() ? 'disabled' : ''}>Extract, draft &amp; compose</button></div>
        ${stepPills(P1)}${errBox('p1')}
      </div>
    </div>
    <div>
      <div class="panel">
        <h2>Key points &amp; passages <span class="rid">r3* · r4_${m.r4_version}*</span></h2>
        ${stale ? `<p class="stale">The concept map changed since these key points were extracted (r1_${m.r1_at_extract} → r1_${m.r1_version}). Run “Extract, draft &amp; compose” again to use the new map.</p>` : ''}
        ${m.r3.length ? '' : '<p class="hint">Run the pipeline to extract key points from the document.</p>'}
        ${m.r3.map((kp, i) => `<div class="passage"><div class="kp"><b>${i + 1}.</b> ${esc(kp)}</div>
          ${m.r4[i] != null ? `<textarea data-r4="${i}" rows="3" class="${m.r4_dirty ? 'edited' : ''}">${esc(m.r4[i])}</textarea>` : ''}</div>`).join('')}
        ${m.r4.length ? `<div class="row"><button class="btn secondary" id="runP2" ${busy() || !m.r4_dirty ? 'disabled' : ''}>Recompose from edited passages</button>
          <span class="hint">${m.r4_dirty ? 'Passages edited (r4_' + m.r4_version + ').' : 'Edit any passage to enable.'}</span></div>${stepPills(P2)}${errBox('p2')}` : ''}
      </div>
      <div class="panel">
        <h2>Article <span class="rid">r5_${m.r5_view + 1}</span>
          <span class="versions">${m.r5_versions.map((v, i) => `<button data-r5="${i}" class="${i === m.r5_view ? 'active' : ''}" title="${esc(v.from)}">r5_${i + 1}</button>`).join('')}</span></h2>
        ${r5 ? `<p class="hint">Composed in ${esc(r5.from)}</p><div class="article">${esc(r5.text)}</div>` : '<p class="hint">No article yet.</p>'}
      </div>
      <div class="panel">
        <h2>Alternative version <span class="rid">r6_${m.r6_version} instruction → r7* → r8</span></h2>
        <p class="hint">Edit the brief, then generate an alternative set of passages from the same key points and compose them into a second article.</p>
        <textarea id="r6" rows="3">${esc(m.r6)}</textarea>
        <div class="row"><button class="btn" id="runP3" ${busy() || !m.r3.length ? 'disabled' : ''}>Generate alternative</button></div>
        ${stepPills(P3)}${errBox('p3')}
        ${m.r7.length ? `<details><summary class="hint">Alternative passages r7* (${m.r7.length})</summary><ol class="items">${m.r7.map(p => `<li>${esc(p)}</li>`).join('')}</ol></details>` : ''}
        ${m.r8 ? `<div class="grid2" style="margin-top:10px"><div><h2>Original <span class="rid">r5_${m.r5_view + 1}</span></h2><div class="article">${esc(r5?.text || '')}</div></div>
          <div><h2>Alternative <span class="rid">r8</span></h2><div class="article">${esc(m.r8)}</div></div></div>` : ''}
      </div>
    </div>
  </div>`;

  $('#r2').oninput = e => { m.r2 = e.target.value; save(); };
  $('#r6').oninput = e => { if (!m._r6edited) { m.r6_version += 1; m._r6edited = true; } m.r6 = e.target.value; save(); };
  $('#r6').onblur = () => { m._r6edited = false; render(); };
  $('#runP1').onclick = runP1;
  $('#runP3').onclick = () => { m._r6edited = false; runP3(); };
  if ($('#runP2')) $('#runP2').onclick = runP2;
  document.querySelectorAll('[data-r4]').forEach(t => t.oninput = e => {
    m.r4[+t.dataset.r4] = e.target.value;
    if (!m.r4_dirty) { m.r4_dirty = true; m.r4_version += 1; const b = $('#runP2'); if (b) b.disabled = busy(); t.classList.add('edited'); }
    save();
  });
  document.querySelectorAll('[data-r5]').forEach(b => b.onclick = () => { m.r5_view = +b.dataset.r5; render(); });
  $('#addNode').onclick = () => {
    const label = $('#newNode').value.trim(); if (!label) return;
    editMap(`added “${label}”`, g => g.nodes.push({ id: 'n' + Date.now().toString(36), label, x: 60 + Math.random() * 340, y: 40 + Math.random() * 300 }));
  };
  $('#newNode').onkeydown = e => { if (e.key === 'Enter') $('#addNode').click(); };
  if ($('#doRename')) $('#doRename').onclick = () => {
    const label = $('#renameNode').value.trim(); if (!label) return;
    editMap(`renamed “${selLabels[0]}” to “${label}”`, g => { g.nodes.find(n => n.id === sel[0]).label = label; });
  };
  if ($('#delNode')) $('#delNode').onclick = () => editMap(`deleted “${selLabels[0]}”`, g => {
    g.nodes = g.nodes.filter(n => n.id !== sel[0]); g.edges = g.edges.filter(e => e.source !== sel[0] && e.target !== sel[0]); m.selNodes = [];
  });
  if ($('#addEdge')) $('#addEdge').onclick = () => {
    const label = $('#edgeLabel').value.trim() || 'relates to';
    editMap(`related “${selLabels[0]}” ${label} “${selLabels[1]}”`, g => { g.edges.push({ source: sel[0], target: sel[1], label }); m.selNodes = []; });
  };
  bindGraph();
}

function bindGraph() {
  const m = state.map; const svg = $('#graph');
  const pt = e => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  let drag = null;
  svg.querySelectorAll('[data-node]').forEach(g => g.onpointerdown = e => {
    const n = m.r1.nodes.find(n => n.id === g.dataset.node); const p = pt(e);
    drag = { n, dx: n.x - p.x, dy: n.y - p.y, moved: false, shift: e.shiftKey }; svg.setPointerCapture(e.pointerId);
  });
  svg.onpointermove = e => {
    if (!drag) return; const p = pt(e);
    drag.n.x = Math.max(40, Math.min(420, p.x + drag.dx)); drag.n.y = Math.max(20, Math.min(360, p.y + drag.dy));
    drag.moved = true;
    const el = svg.querySelector(`[data-node="${drag.n.id}"]`); el.setAttribute('transform', `translate(${drag.n.x},${drag.n.y})`);
  };
  svg.onpointerup = () => {
    if (!drag) return;
    const { n, moved, shift } = drag; drag = null;
    if (moved) { save(); render(); return; } // layout only: not a content change, so r1 version stays
    if (shift && m.selNodes.length === 1 && m.selNodes[0] !== n.id) m.selNodes = [m.selNodes[0], n.id];
    else m.selNodes = m.selNodes.length === 1 && m.selNodes[0] === n.id ? [] : [n.id];
    render();
  };
  svg.querySelectorAll('[data-edge]').forEach(t => t.onclick = () => {
    const visible = m.r1.edges.filter(e => m.r1.nodes.some(n => n.id === e.source) && m.r1.nodes.some(n => n.id === e.target));
    const edge = visible[+t.dataset.edge];
    editMap(`removed relation “${edge.label}”`, g => { g.edges = g.edges.filter(e => e !== edge); });
  });
}

// =========================================================== Outline & Translate (P5)
const P5 = [['p5.outline', 'model generate → r10*'], ['p5.sections', 'model generate → r11*'], ['p5.translate', 'model translate → r12*']];
async function runP5() {
  const o = state.outline;
  await runChain('p5', [
    ['p5.outline', async () => { o.r10 = await step('generateOutline', { r9: o.r9 }); o.r11 = []; o.r12 = []; }],
    ['p5.sections', async () => { o.r11 = await step('generateSections', { r9: o.r9, r10: o.r10 }); }],
    ['p5.translate', async () => { o.r12 = await step('translatePassages', { r11: o.r11, targetLanguage: o.targetLanguage }); }],
  ]);
}
const LANGS = ['Spanish', 'French', 'German', 'Dutch', 'Italian', 'Portuguese', 'Japanese', 'Chinese (Simplified)'];
function renderOutline() {
  const o = state.outline;
  $('#tab-outline').innerHTML = `
  <div class="panel">
    <h2>Request <span class="rid">r9 · instruction language</span></h2>
    <textarea id="r9" rows="2">${esc(o.r9)}</textarea>
    <div class="row"><label class="muted">Translate into</label>
      <select id="lang" style="width:auto">${LANGS.map(l => `<option ${l === o.targetLanguage ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn" id="runP5" ${busy() ? 'disabled' : ''}>Outline, write &amp; translate</button></div>
    ${stepPills(P5)}${errBox('p5')}
  </div>
  ${o.r10.length ? `<div class="panel"><table class="t"><thead><tr><th style="width:18%">Section <span class="rid">r10*</span></th><th>Passage <span class="rid">r11*</span></th><th>Translation <span class="rid">r12*</span></th></tr></thead>
    <tbody>${o.r10.map((h, i) => `<tr><td><b>${esc(h)}</b></td><td>${o.r11[i] != null ? esc(o.r11[i]) : '<span class="muted">…</span>'}</td><td>${o.r12[i] != null ? esc(o.r12[i]) : '<span class="muted">…</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  $('#r9').oninput = e => { o.r9 = e.target.value; save(); };
  $('#lang').onchange = e => { o.targetLanguage = e.target.value; save(); };
  $('#runP5').onclick = runP5;
}

// =========================================================== Brainstorm (P6)
const P6 = [['p6.ideas', 'model generate → r14*'], ['p6.develop', 'model generate → r15*']];
async function runP6() {
  const b = state.brainstorm;
  await runChain('p6', [
    ['p6.ideas', async () => { b.r14 = await step('generateIdeas', { r13: b.r13 }); b.r15 = []; }],
    ['p6.develop', async () => { b.r15 = await step('developIdeas', { r14: b.r14 }); }],
  ]);
}
function renderBrainstorm() {
  const b = state.brainstorm;
  $('#tab-brainstorm').innerHTML = `
  <div class="panel">
    <h2>Problem <span class="rid">r13 · instruction language</span></h2>
    <textarea id="r13" rows="2">${esc(b.r13)}</textarea>
    <div class="row"><button class="btn" id="runP6" ${busy() ? 'disabled' : ''}>Brainstorm</button></div>
    ${stepPills(P6)}${errBox('p6')}
  </div>
  ${b.r14.length ? `<div class="panel"><table class="t"><thead><tr><th style="width:32%">Idea <span class="rid">r14*</span></th><th>Developed pitch <span class="rid">r15*</span></th></tr></thead>
    <tbody>${b.r14.map((x, i) => `<tr><td>${esc(x)}</td><td>${b.r15[i] != null ? esc(b.r15[i]) : '<span class="muted">…</span>'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  $('#r13').oninput = e => { b.r13 = e.target.value; save(); };
  $('#runP6').onclick = runP6;
}

// =========================================================== Code Check (P7)
const P7 = [['p7.explain', 'model translate → r18'], ['p7.extract', 'model extract → r19*'], ['p7.evaluate', 'model evaluate → r20'], ['p7.modify', 'model modify → r16′']];
async function runP7() {
  const c = state.code; const r16 = c.r16_versions[c.r16_versions.length - 1];
  c.r18 = ''; c.r19 = null; c.r20 = '';
  await runChain('p7', [
    ['p7.explain', async () => { c.r18 = await step('explainCode', { r16, r17: c.r17 }); }],
    ['p7.extract', async () => { c.r19 = await step('extractUnmet', { r16, r18: c.r18, r17: c.r17 }); }],
    ['p7.evaluate', async () => { c.r20 = await step('critiqueCode', { r16, r18: c.r18, r19: c.r19 }); }],
    ['p7.modify', async () => {
      const r16_2 = await step('reviseCode', { r16, r20: c.r20 });
      c.r16_versions.push(r16_2); c.r16_view = c.r16_versions.length - 1;
    }],
  ]);
}
const KW = /\b(function|return|const|let|var|if|else|for|while|throw|new|class|def|import|from|export|async|await|try|catch|typeof|of|in|None|True|False|null|undefined|true|false)\b/g;
function highlight(code) {
  return esc(code).split('\n').map(line => {
    const ci = line.search(/\/\/|#(?![\w{])/);
    const [body, comment] = ci >= 0 ? [line.slice(0, ci), line.slice(ci)] : [line, ''];
    const b = body.replace(/(&quot;.*?&quot;|&#39;.*?&#39;|`.*?`)/g, '<span class="tok-s">$1</span>')
      .replace(KW, '<span class="tok-k">$1</span>').replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-n">$1</span>');
    return b + (comment ? `<span class="tok-c">${comment}</span>` : '');
  }).join('\n');
}
function lineDiff(a, b) { // LCS line diff for comparing r16 versions
  const A = a.split('\n'), B = b.split('\n'); const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push(['', A[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(['del', A[i++]]); else out.push(['add', B[j++]]); }
  while (i < n) out.push(['del', A[i++]]); while (j < m) out.push(['add', B[j++]]);
  return out.map(([k, l]) => `<span class="${k}">${k === 'add' ? '+ ' : k === 'del' ? '- ' : '  '}${esc(l)}</span>`).join('\n');
}
function renderCode() {
  const c = state.code; const latest = c.r16_versions.length - 1; const v = c.r16_view;
  const diffs = v > 0 ? lineDiff(c.r16_versions[v - 1], c.r16_versions[v]) : '';
  $('#tab-code').innerHTML = `
  <div class="grid2">
    <div>
      <div class="panel">
        <h2>Code <span class="rid">r16_${latest + 1} · artifact formal</span></h2>
        <textarea id="r16" class="code" rows="14" spellcheck="false">${esc(c.r16_versions[latest])}</textarea>
      </div>
      <div class="panel">
        <h2>Requirements <span class="rid">r17* · instruction language</span></h2>
        <p class="hint">One requirement per line.</p>
        <textarea id="r17" rows="5">${esc(c.r17.join('\n'))}</textarea>
        <div class="row"><button class="btn" id="runP7" ${busy() ? 'disabled' : ''}>Check &amp; revise</button></div>
        ${stepPills(P7)}${errBox('p7')}
      </div>
    </div>
    <div>
      <div class="panel"><h2>What the code does <span class="rid">r18</span></h2>${c.r18 ? `<div style="white-space:pre-wrap">${esc(c.r18)}</div>` : '<p class="hint">—</p>'}</div>
      <div class="panel"><h2>Unmet requirements → fix instructions <span class="rid">r19*</span></h2>
        ${c.r19 == null ? '<p class="hint">—</p>' : c.r19.length ? `<ol class="items">${c.r19.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '<p>All requirements appear to be met.</p>'}</div>
      <div class="panel"><h2>Review <span class="rid">r20 · evaluation</span></h2>${c.r20 ? `<div style="white-space:pre-wrap">${esc(c.r20)}</div>` : '<p class="hint">—</p>'}</div>
      <div class="panel"><h2>Versions <span class="rid">r16</span>
          <span class="versions">${c.r16_versions.map((_, i) => `<button data-r16="${i}" class="${i === v ? 'active' : ''}">r16_${i + 1}</button>`).join('')}</span></h2>
        ${v > 0 ? `<p class="hint">Changes from r16_${v} to r16_${v + 1}</p><pre class="code diff">${diffs}</pre>` : ''}
        <p class="hint" style="margin-top:10px">r16_${v + 1}</p><pre class="code">${highlight(c.r16_versions[v])}</pre>
      </div>
    </div>
  </div>`;
  $('#r16').oninput = e => { // editing the code before a run is editing the current starting version
    c.r16_versions[latest] = e.target.value; save();
  };
  $('#r17').oninput = e => { c.r17 = e.target.value.split('\n').map(s => s.trim()).filter(Boolean); save(); };
  $('#runP7').onclick = runP7;
  document.querySelectorAll('[data-r16]').forEach(b => b.onclick = () => { c.r16_view = +b.dataset.r16; render(); });
}

// =========================================================== Editor (P8, P9)
const P8 = [['p8.assign', 'model assign → r22'], ['p8.expand', 'model expand → r23*']];
const P9 = [['p9.assign', 'model assign → r25'], ['p9.generate', 'model generate → r26*']];
async function runP8() {
  const ed = state.editor; ed.r23 = []; ed.r24 = ''; ed.r24_index = -1;
  await runChain('p8', [
    ['p8.assign', async () => { ed.r22 = await step('classifyMove', { r21: ed.r21 }); }],
    ['p8.expand', async () => { ed.r23 = await step('suggestContinuations', { r21: ed.r21, r22: ed.r22 }); }],
  ]);
}
async function runP9() {
  const ed = state.editor; ed.r26 = [];
  await runChain('p9', [
    ['p9.assign', async () => { ed.r25 = await step('classifyGenre', { r21: ed.r21 }); }],
    ['p9.generate', async () => { ed.r26 = await step('suggestTitles', { r21: ed.r21, r25: ed.r25 }); }],
  ]);
}
function renderEditor() {
  const ed = state.editor;
  $('#tab-editor').innerHTML = `
  <div class="grid2">
    <div class="panel">
      ${ed.r27 ? `<p class="title-display">${esc(ed.r27)}</p>` : ''}
      <h2>Text <span class="rid">r21 · artifact language</span>${ed.r27 ? '<span class="rid">title r27</span>' : ''}</h2>
      <textarea id="r21" rows="18">${esc(ed.r21)}</textarea>
      <div class="row">
        <button class="btn" id="runP8" ${busy() ? 'disabled' : ''}>Suggest how to continue</button>
        <button class="btn secondary" id="runP9" ${busy() ? 'disabled' : ''}>Suggest a title</button>
      </div>
      ${ed.rounds.length ? `<details><summary class="hint">Continuation rounds (${ed.rounds.length})</summary><ol class="history">${ed.rounds.map(r => `<li><span class="chip">${esc(r.move)}</span> inserted: “${esc(r.inserted)}”${r.original !== r.inserted ? ' <i>(edited from suggestion)</i>' : ''}</li>`).join('')}</ol></details>` : ''}
    </div>
    <div>
      <div class="panel">
        <h2>Continue <span class="rid">r22 → r23* → r24</span></h2>
        ${stepPills(P8)}${errBox('p8')}
        ${ed.r22 ? `<p>Last paragraph reads as: <span class="chip">${esc(ed.r22)}</span> <span class="rid">r22 label</span></p>` : '<p class="hint">Ask for suggestions to classify the latest paragraph and see possible continuations.</p>'}
        <div class="cards">${ed.r23.map((s, i) => `<button class="card ${i === ed.r24_index ? 'selected' : ''}" data-r23="${i}">${esc(s)}</button>`).join('')}</div>
        ${ed.r24_index >= 0 ? `<div style="margin-top:10px"><h2>Your continuation <span class="rid">r24 — edit before inserting</span></h2>
          <textarea id="r24" rows="4">${esc(ed.r24)}</textarea>
          <div class="row"><button class="btn" id="insert">Insert into text</button><span class="hint">Then suggest again for the next round.</span></div></div>` : ''}
      </div>
      <div class="panel">
        <h2>Title <span class="rid">r25 → r26* → r27</span></h2>
        ${stepPills(P9)}${errBox('p9')}
        ${ed.r25 ? `<p>Genre: <span class="chip">${esc(ed.r25)}</span> <span class="rid">r25 label</span></p>` : ''}
        <div class="cards">${ed.r26.map((t, i) => `<button class="card ${t === ed.r27 ? 'selected' : ''}" data-r26="${i}">${esc(t)}</button>`).join('')}</div>
      </div>
    </div>
  </div>`;
  $('#r21').oninput = e => { ed.r21 = e.target.value; save(); };
  $('#runP8').onclick = runP8; $('#runP9').onclick = runP9;
  document.querySelectorAll('[data-r23]').forEach(b => b.onclick = () => { ed.r24_index = +b.dataset.r23; ed.r24 = ed.r23[ed.r24_index]; save(); render(); $('#r24')?.focus(); });
  document.querySelectorAll('[data-r26]').forEach(b => b.onclick = () => { ed.r27 = ed.r26[+b.dataset.r26]; save(); render(); });
  if ($('#r24')) {
    $('#r24').oninput = e => { ed.r24 = e.target.value; save(); };
    $('#insert').onclick = () => { // [human modify] r24 → r21: loop back to the text
      const ins = ed.r24.trim(); if (!ins) return;
      ed.rounds.push({ move: ed.r22, original: ed.r23[ed.r24_index], inserted: ins });
      ed.r21 = ed.r21.replace(/\s+$/, '') + ' ' + ins;
      ed.r23 = []; ed.r24 = ''; ed.r24_index = -1; ed.r22 = '';
      save(); render();
    };
  }
}

// =========================================================== shell
function render() {
  const active = document.activeElement?.id; const caret = document.activeElement?.selectionStart;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + state.tab));
  renderMap(); renderOutline(); renderBrainstorm(); renderCode(); renderEditor();
  if (active && document.getElementById(active)) { const el = document.getElementById(active); el.focus(); if (caret != null && el.setSelectionRange) try { el.setSelectionRange(caret, caret); } catch {} }
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { state.tab = b.dataset.tab; save(); render(); });
$('#reset').onclick = () => { if (confirm('Clear all work and restore the examples?')) { localStorage.removeItem(STORE); state = initialState(); render(); } };
render();
