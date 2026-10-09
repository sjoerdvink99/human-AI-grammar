// System X front end. Names follow design.json: text_n, span, referents, svg_n, drawing_n,
// shapes, locations, command. Each handler is labelled with the process (P1–P9) it implements.
import { spliceReplacement, normalizeWhitespace, smartTypography, toCommand } from '/shared/tools.js';
import { sanitizeSvg, renderSvg, shapeBBox, eventToSvgPoint, drawOverlay, highlightSvg } from '/svg.js';

const $ = (sel) => document.querySelector(sel);
const STORE = 'system-x-v1';

// ---------- persistent state ----------
const state = Object.assign(
  { textVersions: [], textCur: -1, svgVersions: [], svgCur: -1, commands: [], activeCommand: -1 },
  JSON.parse(localStorage.getItem(STORE) || '{}'),
);
const save = () => localStorage.setItem(STORE, JSON.stringify(state));

// ---------- transient selection state ----------
let span = null; // span_1: {start, end, text}
let referents = []; // referents_1*: [{start, end, text}]
let shapes = []; // shapes_1*: [{id, tag, bbox}]
let locations = []; // locations_1*: [{x, y}]
let locations2 = []; // locations_2*: [{x, y}]
let svgTab = 'shapes';

const currentText = () => state.textVersions[state.textCur]?.text ?? '';
const currentSvg = () => state.svgVersions[state.svgCur]?.svg ?? '';

// ---------- shared helpers ----------
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function setBusy(pane, msg) {
  const p = $(pane);
  p.querySelector('.busy-veil').hidden = !msg;
  if (msg) p.querySelector('.busy-msg').textContent = msg;
  p.querySelectorAll('button, input, textarea, select').forEach((el) => (el.disabled = !!msg));
}

function showError(id, err) {
  const el = $(id);
  el.hidden = !err;
  el.textContent = err ? String(err.message || err) : '';
}

/** Run one step with loading state and error reporting (the `~` handling). */
async function run(pane, errId, msg, fn) {
  showError(errId, null);
  setBusy(pane, msg);
  try {
    await fn();
  } catch (e) {
    showError(errId, e);
  } finally {
    setBusy(pane, null);
    renderAll();
  }
}

function need(cond, message) {
  if (!cond) throw new Error(message);
}

// =====================================================================
// DOCUMENT (P1–P5)
// =====================================================================

function pushText(text, op) {
  state.textVersions.push({ text, op, at: Date.now() });
  state.textCur = state.textVersions.length - 1;
  span = null;
  referents = [];
  save();
}

function renderDoc() {
  const doc = $('#doc');
  const text = currentText();
  doc.replaceChildren();
  if (!text) {
    doc.innerHTML = '<div class="empty">No document yet — describe one above and press “Generate document”.</div>';
    return;
  }
  // Highlight span_1 (selection) and referents_1* in place.
  const marks = [];
  if (span) marks.push({ ...span, cls: 'sel' });
  referents.forEach((r, i) => marks.push({ ...r, cls: 'ref', n: i + 1 }));
  const cuts = new Set([0, text.length]);
  marks.forEach((m) => (cuts.add(m.start), cuts.add(m.end)));
  const pts = [...cuts].sort((a, b) => a - b);
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const seg = text.slice(a, b);
    const covering = marks.filter((m) => m.start <= a && m.end >= b);
    if (!covering.length) {
      doc.append(seg);
      continue;
    }
    const el = document.createElement('mark');
    el.textContent = seg;
    el.className = covering.map((m) => m.cls).join(' ');
    const ref = covering.find((m) => m.n && m.start === a);
    if (ref) el.dataset.n = '@' + ref.n;
    doc.append(el);
  }
}

function offsetIn(container, node, off) {
  const r = document.createRange();
  r.selectNodeContents(container);
  r.setEnd(node, off);
  return r.toString().length;
}

// P2 / P3 [human select]: a text selection in the document becomes span_1.
function captureSelection() {
  const sel = window.getSelection();
  const doc = $('#doc');
  if (!sel.rangeCount || !currentText()) return;
  const range = sel.getRangeAt(0);
  if (range.collapsed || !doc.contains(range.startContainer) || !doc.contains(range.endContainer)) return;
  const start = offsetIn(doc, range.startContainer, range.startOffset);
  const end = offsetIn(doc, range.endContainer, range.endOffset);
  const text = currentText().slice(start, end);
  if (!text.trim()) return;
  span = { start, end, text };
  sel.removeAllRanges();
  renderAll();
}
$('#doc').addEventListener('mouseup', captureSelection);
$('#doc').addEventListener('keyup', (e) => e.shiftKey && captureSelection());

function renderTextOps() {
  $('#span-view').textContent = span ? `“${clip(span.text, 80)}”` : 'none';
  $('#span-view').classList.toggle('muted', !span);
  $('#next-ref').textContent = referents.length + 1;
  const box = $('#referents');
  box.replaceChildren();
  referents.forEach((r, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip ref';
    const b = document.createElement('b');
    b.textContent = `@${i + 1} `;
    chip.append(b, clip(r.text, 40));
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Remove referent';
    x.onclick = () => {
      referents.splice(i, 1);
      renderAll();
    };
    chip.append(x);
    box.append(chip);
  });
  fillVersions('#text-versions', state.textVersions, state.textCur);
}

// P1 [model generate]~ : text_instruction_1 -> text_1
$('#p1').addEventListener('submit', (e) => {
  e.preventDefault();
  const text_instruction = $('#text-instruction').value;
  run('#doc-pane', '#text-error', 'Writing the document…', async () => {
    need(text_instruction.trim(), 'Describe the document first.');
    const { text } = await api('/api/text/generate', { text_instruction });
    $('#text-prompt').textContent = text_instruction;
    pushText(text, 'generated');
  });
});

// P2 [human specify] -> [tool compose] -> [model modify]~ -> [tool compose] : text_1 -> text_2
$('#p2').addEventListener('submit', (e) => {
  e.preventDefault();
  const local_instruction = $('#local-instruction').value;
  const text = currentText();
  const s = span;
  run('#doc-pane', '#text-error', 'Rewriting the selection…', async () => {
    need(text, 'Generate a document first.');
    need(s, 'Select a passage in the document first.');
    need(local_instruction.trim(), 'Say how to rewrite the selection.');
    const { localized_prompt, replacement } = await api('/api/text/local', { text, span: s, local_instruction });
    $('#text-prompt').textContent = localized_prompt;
    pushText(spliceReplacement(text, s, replacement), 'rewrote selection: ' + local_instruction);
    $('#local-instruction').value = '';
  });
});

// P3 [human select] referents_1*: add the current selection as the next @n.
$('#add-referent').addEventListener('click', () => {
  showError('#text-error', null);
  if (!span) return showError('#text-error', 'Select a passage in the document, then add it.');
  referents.push(span);
  span = null;
  renderAll();
});

// P3 [tool compose] -> [model modify]~ : text_2 -> text_3
$('#p3').addEventListener('submit', (e) => {
  e.preventDefault();
  const reference_instruction = $('#reference-instruction').value;
  const text = currentText();
  const refs = referents.slice();
  run('#doc-pane', '#text-error', 'Applying the instruction with references…', async () => {
    need(text, 'Generate a document first.');
    need(reference_instruction.trim(), 'Write an instruction first.');
    need(refs.length, 'Add at least one referent.');
    const r = await api('/api/text/referential', { text, reference_instruction, referents: refs });
    $('#text-prompt').textContent = r.referential_prompt;
    pushText(r.text, 'rewrote with references: ' + reference_instruction);
    $('#reference-instruction').value = '';
  });
});

// P4 [human specify] -> [model modify]~ : text_3 -> text_4
$('#p4').addEventListener('submit', (e) => {
  e.preventDefault();
  const global_instruction = $('#global-instruction').value;
  const text = currentText();
  run('#doc-pane', '#text-error', 'Rewriting the whole document…', async () => {
    need(text, 'Generate a document first.');
    need(global_instruction.trim(), 'Say how to rewrite the document.');
    const r = await api('/api/text/global', { text, global_instruction });
    $('#text-prompt').textContent = global_instruction;
    pushText(r.text, 'rewrote all: ' + global_instruction);
    $('#global-instruction').value = '';
  });
});

// P5 [tool modify] text_4 -> text_5, [tool modify] text_5 -> text_6
$('#p5').addEventListener('submit', (e) => {
  e.preventDefault();
  showError('#text-error', null);
  const text = currentText();
  if (!text) return showError('#text-error', 'Generate a document first.');
  pushText(normalizeWhitespace(text), 'tidy: whitespace');
  pushText(smartTypography(currentText()), 'tidy: typography');
  renderAll();
});

$('#text-versions').addEventListener('change', (e) => {
  state.textCur = Number(e.target.value);
  span = null;
  referents = [];
  save();
  renderAll();
});

// =====================================================================
// DRAWING (P6–P9)
// =====================================================================

/** Every model SVG passes through sanitizeSvg ([tool modify] / validation) before it is stored. */
function pushSvg(raw, op) {
  const svg = sanitizeSvg(raw);
  state.svgVersions.push({ svg, op, at: Date.now() });
  state.svgCur = state.svgVersions.length - 1;
  shapes = [];
  locations = [];
  locations2 = [];
  save();
}

let svgRoot = null;

// [tool translate] svg_n -> drawing_n
function renderCanvas() {
  const canvas = $('#canvas');
  const svg = currentSvg();
  canvas.className = 'canvas mode-' + svgTab;
  if (!svg) {
    canvas.innerHTML = '<div class="empty">No drawing yet — describe one above and press “Generate drawing”.</div>';
    svgRoot = null;
    $('#svg-source').textContent = '';
    return;
  }
  svgRoot = renderSvg(svg, canvas);
  shapes = shapes
    .map((s) => {
      const el = svgRoot.querySelector(`[data-shape-id="${CSS.escape(s.id)}"]`);
      return el ? { ...s, bbox: shapeBBox(svgRoot, el) } : null;
    })
    .filter(Boolean);
  drawOverlay(svgRoot, {
    shapes: svgTab === 'shapes' ? shapes : [],
    locations: svgTab === 'draw' ? locations : svgTab === 'command' ? locations2 : [],
  });
  $('#svg-source').innerHTML = highlightSvg(svg);
}

// P7 [human select] shapes_1*, P8 [human select] locations_1*, P9 [human select] locations_2*
$('#canvas').addEventListener('click', (e) => {
  if (!svgRoot) return;
  if (svgTab === 'shapes') {
    const el = e.target.closest?.('[data-shape-id]');
    if (!el || !svgRoot.contains(el)) {
      if (!e.shiftKey) shapes = [];
    } else {
      const id = el.getAttribute('data-shape-id');
      const has = shapes.some((s) => s.id === id);
      const entry = { id, tag: el.localName, bbox: shapeBBox(svgRoot, el) };
      if (e.shiftKey) shapes = has ? shapes.filter((s) => s.id !== id) : [...shapes, entry];
      else shapes = has && shapes.length === 1 ? [] : [entry];
    }
  } else {
    (svgTab === 'draw' ? locations : locations2).push(eventToSvgPoint(svgRoot, e));
  }
  renderAll();
});

function renderSvgOps() {
  $('#shapes-view').textContent = shapes.length ? shapes.map((s) => s.id).join(', ') : 'none';
  $('#shapes-view').classList.toggle('muted', !shapes.length);
  const fmt = (ls) => (ls.length ? ls.map((p, i) => `${i + 1}: (${Math.round(p.x)}, ${Math.round(p.y)})`).join('   ') : 'none');
  $('#locations-view').textContent = fmt(locations);
  $('#locations2-view').textContent = fmt(locations2);
  $('#locations-view').classList.toggle('muted', !locations.length);
  $('#locations2-view').classList.toggle('muted', !locations2.length);

  const box = $('#commands');
  box.replaceChildren();
  if (!state.commands.length) box.innerHTML = '<span class="muted">No commands yet — use “Draw at points” first.</span>';
  state.commands.forEach((c, i) => {
    const chip = document.createElement('span');
    chip.className = 'chip cmd' + (i === state.activeCommand ? ' active' : '');
    chip.title = c.text;
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'pick';
    pick.textContent = '✎ ' + c.label;
    pick.onclick = () => {
      state.activeCommand = i;
      save();
      renderAll();
    };
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Delete command';
    x.onclick = () => {
      state.commands.splice(i, 1);
      if (state.activeCommand >= state.commands.length) state.activeCommand = state.commands.length - 1;
      save();
      renderAll();
    };
    chip.append(pick, x);
    box.append(chip);
  });
  fillVersions('#svg-versions', state.svgVersions, state.svgCur);
}

$('#clear-shapes').onclick = () => ((shapes = []), renderAll());
$('#clear-locations').onclick = () => ((locations = []), renderAll());
$('#clear-locations2').onclick = () => ((locations2 = []), renderAll());

// P6 [model generate]~ -> [tool modify] -> [tool translate] : image_instruction_1 -> svg_2 + drawing_1
$('#p6').addEventListener('submit', (e) => {
  e.preventDefault();
  const image_instruction = $('#image-instruction').value;
  run('#draw-pane', '#svg-error', 'Drawing…', async () => {
    need(image_instruction.trim(), 'Describe the picture first.');
    const { svg } = await api('/api/svg/generate', { image_instruction });
    $('#svg-prompt').textContent = image_instruction;
    pushSvg(svg, 'generated');
  });
});

// P7 [human specify] -> [tool compose] -> [model modify]~ -> [tool translate] : svg_2 -> svg_3 + drawing_2
$('#p7').addEventListener('submit', (e) => {
  e.preventDefault();
  const image_edit_instruction = $('#image-edit-instruction').value;
  const svg = currentSvg();
  const sel = shapes.slice();
  run('#draw-pane', '#svg-error', 'Editing the selected shapes…', async () => {
    need(svg, 'Generate a drawing first.');
    need(sel.length, 'Click one or more shapes first.');
    need(image_edit_instruction.trim(), 'Say how to change the shapes.');
    const r = await api('/api/svg/edit', { svg, shapes: sel, image_edit_instruction });
    $('#svg-prompt').textContent = r.image_edit_prompt;
    pushSvg(r.svg, 'edited shapes: ' + image_edit_instruction);
    $('#image-edit-instruction').value = '';
  });
});

// P8 [human specify] + [human select] -> [tool compose] -> [model modify]~ -> [tool translate] : svg_3 -> svg_4 + drawing_3
// followed by P9 [tool translate] draw_instruction_1 -> command_1
$('#p8').addEventListener('submit', (e) => {
  e.preventDefault();
  const draw_instruction = $('#draw-instruction').value;
  const svg = currentSvg();
  const locs = locations.slice();
  run('#draw-pane', '#svg-error', 'Drawing at the chosen points…', async () => {
    need(svg, 'Generate a drawing first.');
    need(draw_instruction.trim(), 'Say what to draw.');
    need(locs.length, 'Click at least one location on the drawing.');
    const r = await api('/api/svg/draw', { svg, instruction: draw_instruction, locations: locs });
    $('#svg-prompt').textContent = r.prompt;
    pushSvg(r.svg, 'drew: ' + draw_instruction);
    // P9 [tool translate]: draw_instruction_1 -> command_1
    const command = toCommand(draw_instruction);
    let idx = state.commands.findIndex((c) => c.text === command.text);
    if (idx < 0) idx = state.commands.push(command) - 1;
    state.activeCommand = idx;
    save();
  });
});

// P9 [human select] locations_2* -> [tool compose] -> [model modify]~ -> [tool translate] : svg_4 -> svg_5 + drawing_4
$('#p9').addEventListener('submit', (e) => {
  e.preventDefault();
  const svg = currentSvg();
  const command = state.commands[state.activeCommand];
  const locs = locations2.slice();
  run('#draw-pane', '#svg-error', 'Applying the command…', async () => {
    need(svg, 'Generate a drawing first.');
    need(command, 'Pick a command first.');
    need(locs.length, 'Click at least one location on the drawing.');
    const r = await api('/api/svg/draw', { svg, instruction: command.text, locations: locs });
    $('#svg-prompt').textContent = r.prompt;
    pushSvg(r.svg, 'command: ' + command.label);
  });
});

$('#svg-versions').addEventListener('change', (e) => {
  state.svgCur = Number(e.target.value);
  shapes = [];
  locations = [];
  locations2 = [];
  save();
  renderAll();
});

// =====================================================================
// shared UI
// =====================================================================

function fillVersions(sel, versions, cur) {
  const el = $(sel);
  el.replaceChildren();
  if (!versions.length) el.append(new Option('—', -1));
  versions.forEach((v, i) => el.append(new Option(`v${i + 1} · ${clip(v.op, 40)}`, i, false, i === cur)));
}

function clip(s, n) {
  s = String(s).replace(/\s+/g, ' ');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

document.querySelectorAll('.tabs').forEach((nav) => {
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    nav.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll(`#${nav.dataset.for} > .op`).forEach((f) => (f.hidden = f.dataset.tab !== b.dataset.tab));
    if (nav.dataset.for === 'svg-ops') svgTab = b.dataset.tab;
    renderAll();
  });
});

$('#reset').addEventListener('click', () => {
  if (!confirm('Clear the document, drawing, all versions and saved commands?')) return;
  localStorage.removeItem(STORE);
  location.reload();
});

function renderAll() {
  renderDoc();
  renderTextOps();
  renderCanvas();
  renderSvgOps();
}

window.addEventListener('resize', () => renderCanvas());
renderAll();
