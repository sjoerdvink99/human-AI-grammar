// System X front end. Identifiers follow design.json (r1 … r21); see README "Design → code map".
import { spliceSpan, viewBoxOf, translateRepeatInstruction } from '/shared/tools.js';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'system-x-state-v1';

const state = loadState() || {
  mode: 'write',
  write: { versions: [], view: null, r3: null, r8: [], pendingR6: null, lastPrompt: '' },
  draw: { versions: [], view: null, regions: [], r17: null, r20: null, lastPrompt: '' },
};
let busy = false;

function loadState() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY));
  } catch {
    return null;
  }
}
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

// ------------------------------------------------------------------ shared helpers

function setStatus(msg, kind) {
  const el = $('status');
  el.className = 'status' + (kind === 'error' ? ' error' : '');
  el.innerHTML = kind === 'busy' ? `<span class="spinner"></span>${esc(msg)}` : esc(msg || '');
}

async function api(path, body, label) {
  if (busy) return null;
  busy = true;
  document.querySelectorAll('button').forEach((b) => (b.dataset.wasDisabled = b.disabled, (b.disabled = true)));
  setStatus(label + '…', 'busy');
  if (path.startsWith('/api/draw')) $('d-canvas').classList.add('busy');
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    setStatus('Done');
    setTimeout(() => !busy && setStatus(''), 2500);
    return data;
  } catch (e) {
    setStatus(e.message, 'error');
    return null;
  } finally {
    busy = false;
    $('d-canvas').classList.remove('busy');
    document.querySelectorAll('button').forEach((b) => (b.disabled = b.dataset.wasDisabled === 'true'));
    renderAll();
  }
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// ------------------------------------------------------------------ mode tabs

document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => {
    state.mode = t.dataset.mode;
    save();
    renderAll();
  }),
);

// ================================================================== WRITE MODE

const W = () => state.write;
const latestDoc = () => W().versions[W().versions.length - 1]?.text ?? null;
const viewingOld = () => W().view !== null && W().view !== W().versions.length - 1;
const shownIndex = () => (W().view === null ? W().versions.length - 1 : W().view);

function pushDoc(text, op) {
  W().versions.push({ text, op, at: Date.now() });
  W().view = null;
  W().r3 = null;
  W().r8 = [];
  W().pendingR6 = null;
  save();
}

// Process 1: (r1) -> [model generate]~ -> (r2_1)
$('w-generate').addEventListener('click', async () => {
  const r1 = $('w-r1').value.trim();
  if (!r1) return setStatus('Write a request first (r1)', 'error');
  if (W().versions.length && !confirm('Generate a new document? The current one stays in the version list.')) return;
  W().lastPrompt = r1;
  const out = await api('/api/write/generate', { r1 }, 'Writing');
  if (out) pushDoc(out.r2, 'generate');
  renderAll();
});

// Process 2: [human select] -> r3 (mouse selection on the document)
$('w-doc').addEventListener('mouseup', () => {
  if (viewingOld()) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const doc = $('w-doc');
  if (!doc.contains(range.startContainer) || !doc.contains(range.endContainer)) return;
  const pre = document.createRange();
  pre.selectNodeContents(doc);
  pre.setEnd(range.startContainer, range.startOffset);
  let start = pre.toString().length;
  let text = range.toString();
  const lead = text.length - text.trimStart().length;
  text = text.trim();
  if (!text) return;
  start += lead;
  // Snap to whole words so a passage never starts or ends mid-word.
  const full = latestDoc();
  let end = start + text.length;
  const isWord = (c) => c !== undefined && /[\p{L}\p{N}'’_-]/u.test(c);
  while (start > 0 && isWord(full[start - 1]) && isWord(full[start])) start--;
  while (end < full.length && isWord(full[end]) && isWord(full[end - 1])) end++;
  text = full.slice(start, end);
  W().r3 = { start, end, text };
  W().pendingR6 = null;
  sel.removeAllRanges();
  save();
  renderAll();
});

// Process 2: [human specify] r4 -> [tool compose] r5 -> [model modify]~ r6
async function rewriteSpan() {
  const r4 = $('w-r4').value.trim();
  if (!W().r3) return setStatus('Select a passage first (r3)', 'error');
  if (!r4) return setStatus('Say how the passage should change (r4)', 'error');
  const out = await api('/api/write/rewrite-span', { r2: latestDoc(), r3: W().r3, r4 }, 'Rewriting passage');
  if (out) {
    W().pendingR6 = out.r6;
    W().lastPrompt = out.r5;
    save();
  }
  renderAll();
}
$('w-rewrite').addEventListener('click', rewriteSpan);
$('w-r6-retry').addEventListener('click', rewriteSpan);
$('w-r6-discard').addEventListener('click', () => {
  W().pendingR6 = null;
  save();
  renderAll();
});
// Process 2: [tool compose] r2_1 + r6 -> r2_2 (after human review of the ~ output)
$('w-r6-accept').addEventListener('click', () => {
  try {
    pushDoc(spliceSpan(latestDoc(), W().r3, W().pendingR6), 'rewrite selection');
    $('w-r4').value = '';
  } catch (e) {
    setStatus(e.message, 'error');
  }
  renderAll();
});

// Process 3: [human select] r8* (adds the current selection to the list of focus passages)
$('w-r8-add').addEventListener('click', () => {
  const r3 = W().r3;
  if (!r3) return setStatus('Select a passage in the document first', 'error');
  if (!W().r8.some((s) => s.start < r3.end && r3.start < s.end)) W().r8.push(r3);
  W().r8.sort((a, b) => a.start - b.start);
  W().r3 = null;
  W().pendingR6 = null;
  save();
  renderAll();
});
$('w-r8').addEventListener('click', (e) => {
  const i = e.target.dataset.remove;
  if (i === undefined) return;
  W().r8.splice(Number(i), 1);
  save();
  renderAll();
});
// Process 3: [tool compose] r9 -> [model modify]~ -> r2_3
$('w-multi-apply').addEventListener('click', async () => {
  const r7 = $('w-r7').value.trim();
  if (!r7) return setStatus('Write the instruction first (r7)', 'error');
  if (!W().r8.length) return setStatus('Add at least one focus passage (r8)', 'error');
  const out = await api('/api/write/edit-spans', { r2: latestDoc(), r7, r8: W().r8 }, 'Editing focus passages');
  if (out) {
    W().lastPrompt = out.r9;
    pushDoc(out.r2, 'focused edit: ' + r7);
    $('w-r7').value = '';
  }
  renderAll();
});

// Process 4: [human specify] r10 -> [model modify]~ -> r2_4
$('w-global').addEventListener('click', async () => {
  const r10 = $('w-r10').value.trim();
  if (!r10) return setStatus('Write the instruction first (r10)', 'error');
  W().lastPrompt = r10;
  const out = await api('/api/write/global-edit', { r2: latestDoc(), r10 }, 'Revising document');
  if (out) {
    pushDoc(out.r2, 'edit: ' + r10);
    $('w-r10').value = '';
  }
  renderAll();
});

// Process 5: [tool modify] -> r2_5 -> [tool modify] -> r2_6
$('w-finalize').addEventListener('click', async () => {
  const out = await api('/api/write/finalize', { r2: latestDoc() }, 'Finalizing');
  if (out) {
    pushDoc(out.r2_5, 'clean up');
    pushDoc(out.r2_6, 'number headings');
  }
  renderAll();
});
$('w-download').addEventListener('click', () => {
  const text = W().versions[shownIndex()]?.text;
  if (!text) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  a.download = 'document.md';
  a.click();
});

// Version history: view earlier versions, restore one as current.
$('w-history').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  W().view = Number(li.dataset.i);
  save();
  renderAll();
});
$('w-back-latest').addEventListener('click', () => {
  W().view = null;
  save();
  renderAll();
});
$('w-restore').addEventListener('click', () => {
  const v = W().versions[W().view];
  pushDoc(v.text, `restore r2_${W().view + 1}`);
  renderAll();
});

function renderDoc(text, r3, r8) {
  // Split the text into segments at every line and span boundary so marks and heading styles never overlap badly.
  const cuts = new Set([0, text.length]);
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') (cuts.add(i), cuts.add(i + 1));
  const spans = [];
  if (r3) spans.push({ ...r3, cls: 'r3' });
  r8.forEach((s, i) => spans.push({ ...s, cls: 'r8', n: i + 1 }));
  spans.forEach((s) => (cuts.add(s.start), cuts.add(s.end)));
  const pts = [...cuts].filter((c) => c >= 0 && c <= text.length).sort((a, b) => a - b);
  const lineLevel = (pos) => {
    const ls = text.lastIndexOf('\n', pos - 1) + 1;
    const m = text.slice(ls, ls + 7).match(/^(#{1,6})\s/);
    return m ? m[1].length : 0;
  };
  let html = '';
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    let seg = esc(text.slice(a, b));
    const lvl = text[a] === '\n' ? 0 : lineLevel(a);
    if (lvl) seg = `<span class="h h${Math.min(lvl, 3)}">${seg}</span>`;
    for (const s of spans) {
      if (s.start <= a && b <= s.end) {
        const label = s.cls === 'r8' && s.start === a ? ` data-n="${s.n}"` : '';
        seg = `<mark class="${s.cls}"${label}>${seg}</mark>`;
      }
    }
    html += seg;
  }
  return html;
}

function renderWrite() {
  const w = W();
  const has = w.versions.length > 0;
  const idx = shownIndex();
  $('w-empty').classList.toggle('hidden', has);
  $('w-doc').classList.toggle('hidden', !has);
  $('w-viewing-old').classList.toggle('hidden', !viewingOld());
  $('w-doc').classList.toggle('readonly', viewingOld());
  $('w-version-label').textContent = has ? `r2_${idx + 1} · ${w.versions[idx].op}` : 'No document yet';
  if (has) $('w-doc').innerHTML = viewingOld() ? renderDoc(w.versions[idx].text, null, []) : renderDoc(latestDoc(), w.r3, w.r8);
  // Label the focus passages (CSS cannot read data-n into ::before on marks reliably across nesting, so set a title).
  document.querySelectorAll('#w-doc mark.r8[data-n]').forEach((m) => (m.title = 'Focus passage ' + m.dataset.n));

  $('w-r3').textContent = w.r3 ? w.r3.text : 'Select a passage in the document.';
  $('w-r3').classList.toggle('muted', !w.r3);
  $('w-r6-box').classList.toggle('hidden', !w.pendingR6);
  if (w.pendingR6) {
    $('w-r6-before').textContent = w.r3?.text ?? '';
    $('w-r6').textContent = w.pendingR6;
  }
  $('w-r8').innerHTML = w.r8
    .map((s, i) => `<li>${esc(s.text.length > 70 ? s.text.slice(0, 70) + '…' : s.text)} <button class="link x" data-remove="${i}">remove</button></li>`)
    .join('');
  $('w-history').innerHTML = w.versions
    .map((v, i) => `<li data-i="${i}" class="${i === idx ? 'viewing' : ''}"><span class="vid">r2_${i + 1}</span><span>${esc(v.op)}</span></li>`)
    .reverse()
    .join('');
  $('w-last-prompt').textContent = w.lastPrompt || '—';

  if (!busy) {
    const editable = has && !viewingOld();
    ['w-rewrite', 'w-r8-add', 'w-multi-apply', 'w-global', 'w-finalize'].forEach((id) => ($(id).disabled = !editable));
    $('w-download').disabled = !has;
    $('w-rewrite').disabled = !editable || !w.r3;
    $('w-multi-apply').disabled = !editable || !w.r8.length;
  }
}

// ================================================================== DRAW MODE

const D = () => state.draw;
const latestSvg = () => D().versions[D().versions.length - 1]?.svg ?? null;
const shownSvgIndex = () => (D().view === null ? D().versions.length - 1 : D().view);
const svgNS = 'http://www.w3.org/2000/svg';

function pushSvg(svg, op) {
  D().versions.push({ svg, op, at: Date.now() });
  D().view = null;
  D().regions = [];
  save();
}

// Process 6: (r11) -> [model generate]~ -> r12_1 -> [tool modify] -> r12_2 -> [tool translate] -> r13_1
$('d-generate').addEventListener('click', async () => {
  const r11 = $('d-r11').value.trim();
  if (!r11) return setStatus('Describe the drawing first (r11)', 'error');
  D().lastPrompt = r11;
  const out = await api('/api/draw/generate', { r11 }, 'Drawing');
  if (out) {
    pushSvg(out.r12, 'generate');
    D().r17 = null;
    D().r20 = null;
  }
  renderAll();
});

// [human select] regions r14* / r18*: drag rectangles on the overlay (SVG user coordinates).
let drag = null;
const overlay = $('d-overlay');
function toUser(evt) {
  const p = overlay.createSVGPoint();
  p.x = evt.clientX;
  p.y = evt.clientY;
  return p.matrixTransform(overlay.getScreenCTM().inverse());
}
overlay.addEventListener('mousedown', (e) => {
  if (busy || !latestSvg() || e.target.closest('.rdel')) return;
  if (D().view !== null && D().view !== D().versions.length - 1) return setStatus('Return to the latest version to mark regions', 'error');
  const p = toUser(e);
  drag = { x0: p.x, y0: p.y, el: document.createElementNS(svgNS, 'rect') };
  drag.el.setAttribute('class', 'region');
  overlay.appendChild(drag.el);
  e.preventDefault();
});
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const p = toUser(e);
  const r = { x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) };
  drag.r = r;
  Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h }).forEach(([k, v]) => drag.el.setAttribute(k, v));
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const r = drag.r;
  drag.el.remove();
  drag = null;
  const vb = viewBoxOf(latestSvg());
  if (r && r.w > vb[2] / 100 && r.h > vb[3] / 100) {
    D().regions.push(r);
    save();
  }
  renderDraw();
});
overlay.addEventListener('click', (e) => {
  const del = e.target.closest('.rdel');
  if (!del) return;
  D().regions.splice(Number(del.dataset.i), 1);
  save();
  renderDraw();
});
$('d-clear-regions').addEventListener('click', () => {
  D().regions = [];
  save();
  renderDraw();
});
$('d-regions').addEventListener('click', (e) => {
  const i = e.target.dataset.remove;
  if (i === undefined) return;
  D().regions.splice(Number(i), 1);
  save();
  renderDraw();
});

/** Which drawing elements overlap a region (sent with the selection so the model knows what is inside). */
function elementsIn(region) {
  const root = $('d-render').querySelector('svg');
  if (!root) return [];
  const inv = overlay.getScreenCTM().inverse();
  const pt = overlay.createSVGPoint();
  const toU = (x, y) => ((pt.x = x), (pt.y = y), pt.matrixTransform(inv));
  const found = [];
  root.querySelectorAll('[id]').forEach((el) => {
    if (el.closest('defs, clipPath, mask, pattern, linearGradient, radialGradient, symbol')) return;
    if (!/^(rect|circle|ellipse|line|polyline|polygon|path|text|g|image|use)$/.test(el.tagName)) return;
    const b = el.getBoundingClientRect();
    if (!b.width && !b.height) return;
    const a = toU(b.left, b.top);
    const c = toU(b.right, b.bottom);
    if (a.x < region.x + region.w && region.x < c.x && a.y < region.y + region.h && region.y < c.y) {
      // Skip groups that cover most of the drawing: they are containers, not targets.
      const vb = viewBoxOf(latestSvg());
      if (el.tagName === 'g' && (c.x - a.x) * (c.y - a.y) > 0.6 * vb[2] * vb[3]) return;
      found.push({ id: el.id, tag: el.tagName });
    }
  });
  return found.slice(0, 40);
}

// Processes 7 / 8 / 9: [tool compose] -> [model modify]~ -> r12_n -> [tool translate] -> r13_n
$('d-apply').addEventListener('click', async () => {
  const repeating = !!D().r20;
  const instruction = repeating ? D().r20 : $('d-instruction').value.trim();
  if (!D().regions.length) return setStatus('Mark at least one region on the drawing', 'error');
  if (!instruction) return setStatus('Write an instruction first', 'error');
  const regions = D().regions.map((r) => ({ ...r, elements: elementsIn(r) }));
  const out = await api('/api/draw/edit', { r12: latestSvg(), regions, instruction }, repeating ? 'Repeating edit' : 'Editing drawing');
  if (out) {
    D().lastPrompt = out.prompt;
    pushSvg(out.r12, repeating ? 'repeat: ' + D().r17 : 'edit: ' + instruction);
    if (!repeating) {
      D().r17 = instruction; // r17 is carried forward for process 9
      $('d-instruction').value = '';
    }
    D().r20 = null;
    save();
  }
  renderAll();
});

// Process 9: [tool translate] r17 -> r20, then the human marks new regions (r18_2).
$('d-repeat').addEventListener('click', () => {
  if (!D().r17) return;
  D().r20 = translateRepeatInstruction(D().r17);
  D().regions = [];
  save();
  setStatus('Mark the new regions, then press Apply edit');
  renderAll();
});
$('d-repeat-cancel').addEventListener('click', () => {
  D().r20 = null;
  save();
  renderAll();
});

$('d-history').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  const i = Number(li.dataset.i);
  if (i === D().versions.length - 1) D().view = null;
  else if (confirm(`Restore r12_${i + 1} as the current drawing? (Cancel just shows it.)`)) {
    pushSvg(D().versions[i].svg, `restore r12_${i + 1}`);
  } else D().view = i;
  save();
  renderAll();
});

function highlightSvg(code) {
  return esc(code)
    .replace(/(&lt;\/?)([a-zA-Z][\w:-]*)/g, '$1<span class="tag">$2</span>')
    .replace(/([\w:-]+)=(&quot;[^&]*?&quot;)/g, '<span class="attr">$1</span>=<span class="val">$2</span>');
}

let renderedSvg = null;
function renderDraw() {
  const d = D();
  const has = d.versions.length > 0;
  const idx = shownSvgIndex();
  const svg = has ? d.versions[idx].svg : null;
  $('d-empty').classList.toggle('hidden', has);
  $('d-canvas').classList.toggle('hidden', !has);
  $('d-version-label').textContent = has ? `r12_${idx + 1} · ${d.versions[idx].op}${idx !== d.versions.length - 1 ? ' (earlier version)' : ''}` : 'No drawing yet';

  // [tool translate] r12 -> r13: render the sanitised SVG.
  if (svg !== renderedSvg) {
    $('d-render').innerHTML = svg || '';
    renderedSvg = svg;
    $('d-code').innerHTML = svg ? highlightSvg(svg) : '';
  }
  if (svg) {
    const vb = viewBoxOf(svg);
    overlay.setAttribute('viewBox', vb.join(' '));
    const s = vb[2] / 60;
    overlay.innerHTML = d.regions
      .map(
        (r, i) => `<rect class="region" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>
        <text class="rlabel" x="${r.x + s * 0.3}" y="${r.y + s * 1.1}" style="font-size:${s}px">${i + 1}</text>
        <g class="rdel" data-i="${i}" transform="translate(${r.x + r.w - s * 1.1} ${r.y + s * 0.1})">
          <rect width="${s}" height="${s}" rx="${s / 5}"/><text x="${s / 2}" y="${s * 0.72}" text-anchor="middle" style="font-size:${s * 0.8}px">×</text></g>`,
      )
      .join('');
  }
  $('d-regions').innerHTML = d.regions
    .map((r, i) => `<li>Region ${i + 1}: ${Math.round(r.w)}×${Math.round(r.h)} at (${Math.round(r.x)}, ${Math.round(r.y)}) <button class="link x" data-remove="${i}">remove</button></li>`)
    .join('');

  $('d-repeat-banner').classList.toggle('hidden', !d.r20);
  $('d-r20').textContent = d.r20 || '';
  $('d-instruction').classList.toggle('hidden', !!d.r20);
  $('d-history').innerHTML = d.versions
    .map(
      (v, i) =>
        `<li data-i="${i}" class="${i === idx ? 'viewing' : ''}" title="${esc(v.op)}"><div class="t"><img alt="" style="width:100%;height:100%;object-fit:contain" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(v.svg)}"></div>r12_${i + 1}</li>`,
    )
    .reverse()
    .join('');
  $('d-last-prompt').textContent = d.lastPrompt || '—';
  if (!busy) {
    const latest = has && idx === d.versions.length - 1;
    $('d-apply').disabled = !latest || !d.regions.length;
    $('d-repeat').disabled = !latest || !d.r17 || !!d.r20;
  }
}

// ------------------------------------------------------------------ render

function renderAll() {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === state.mode));
  $('mode-write').classList.toggle('hidden', state.mode !== 'write');
  $('mode-draw').classList.toggle('hidden', state.mode !== 'draw');
  renderWrite();
  renderDraw();
}
renderAll();
