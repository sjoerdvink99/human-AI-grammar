// System X — front end. Human steps (select, specify) and the wiring of the
// tool and model steps from design.json. Pure tool logic lives in lib/core.js.
import {
  History, segmentsHaveRefs, segmentsToPlain, refLabel, rangesOverlap,
  composeGeneratePrompt, composeLocalizedPrompt, cleanReplacement, spliceReplacement,
  composeReferentialPrompt, composeGlobalPrompt, cleanDocument,
  prepareSvg, composeImagePrompt, composeImageEditPrompt, composeSvgPrompt,
  abstractCommand, fillCommand,
} from './lib/core.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// State (named after design identifiers)
// ---------------------------------------------------------------------------
const state = {
  mode: 'text',
  busy: false,
  // text processes 1–5
  textHistory: new History(), // text_1 … text_n
  textKind: 'prose',
  span: null, // span_1: {start,end,text}
  textDirty: false, // manual edits not yet committed
  // image processes 6–9
  svgHistory: new History(), // svg_n (each already passed through ensureUniqueIds)
  shapes: [], // shapes_1*: selected element ids
  commands: loadCommands(), // command_n
  pendingCommand: null, // {command, locations: []} while picking locations_2*
  lastDrawInstruction: null, // draw_instruction_1 (segments)
  // regeneration
  lastRun: { text: null, image: null }, // {run: () => Promise, resultIndex}
};
state.textHistory.push('', 'Empty');
state.svgHistory.push('', 'Empty');

// ---------------------------------------------------------------------------
// Model boundary (the server calls the provider through callModel())
// ---------------------------------------------------------------------------
async function model(op, prompt) {
  const res = await fetch('/api/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, prompt }),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data.output;
}

let busyTimer = null;
async function withBusy(label, fn) {
  if (state.busy) return;
  state.busy = true;
  const started = Date.now();
  $('busy').hidden = false;
  const tick = () => ($('busy-label').textContent = `${label} ${Math.round((Date.now() - started) / 1000)}s`);
  tick();
  busyTimer = setInterval(tick, 500);
  renderAll();
  try {
    await fn();
  } catch (e) {
    toast(e.message, true);
  } finally {
    clearInterval(busyTimer);
    state.busy = false;
    $('busy').hidden = true;
    renderAll();
  }
}

/** Run a model step and remember how to regenerate it from the same input. */
async function runGenerative(kind, label, run) {
  const history = kind === 'text' ? state.textHistory : state.svgHistory;
  const entry = { run: null, resultIndex: null };
  entry.run = async () => {
    const { value, versionLabel } = await run();
    history.push(value, versionLabel);
    entry.resultIndex = history.index;
  };
  state.lastRun[kind] = entry;
  await withBusy(label, entry.run);
}

function regenerate(kind) {
  const entry = state.lastRun[kind];
  if (!entry) return;
  const history = kind === 'text' ? state.textHistory : state.svgHistory;
  if (entry.resultIndex !== null && history.index === entry.resultIndex) history.dropCurrent();
  else if (entry.resultIndex !== null) return toast('The document changed since the last model step; regenerate is unavailable.', true);
  entry.resultIndex = null;
  if (kind === 'image') { state.shapes = []; }
  withBusy('Regenerating…', entry.run);
}

// ---------------------------------------------------------------------------
// Prompt bar (contenteditable with reference chips)
// ---------------------------------------------------------------------------
function readSegments(el) {
  const segs = [];
  const pushText = (t) => {
    if (!t) return;
    const last = segs[segs.length - 1];
    if (last && last.type === 'text') last.text += t; else segs.push({ type: 'text', text: t });
  };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) pushText(child.textContent.replace(/ /g, ' '));
      else if (child.classList?.contains('chip')) segs.push({ type: 'ref', ref: JSON.parse(child.dataset.ref) });
      else if (child.nodeName === 'BR') pushText('\n');
      else { if (child.nodeName === 'DIV' && segs.length) pushText('\n'); walk(child); }
    }
  };
  walk(el);
  return segs;
}

function makeChip(ref) {
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.contentEditable = 'false';
  chip.dataset.ref = JSON.stringify(ref);
  chip.innerHTML = '<span class="n"></span><span class="lbl"></span><button class="x" title="Remove reference">×</button>';
  chip.querySelector('.lbl').textContent = refLabel(ref);
  chip.querySelector('.x').addEventListener('mousedown', (e) => { e.preventDefault(); chip.remove(); onPromptChanged(); });
  return chip;
}

function caretRangeAt(x, y) {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const p = document.caretPositionFromPoint?.(x, y);
  if (!p) return null;
  const r = document.createRange();
  r.setStart(p.offsetNode, p.offset);
  return r;
}

/** Insert a reference chip into a prompt at the drop point (or at the end). */
function insertChip(promptEl, ref, x, y) {
  const chip = makeChip(ref);
  const space = document.createTextNode(' ');
  let range = x != null ? caretRangeAt(x, y) : null;
  if (!range || !promptEl.contains(range.startContainer)) {
    promptEl.append(chip, space);
  } else {
    range.insertNode(space);
    range.insertNode(chip);
  }
  const sel = getSelection();
  const r = document.createRange();
  r.setStartAfter(space);
  sel.removeAllRanges();
  sel.addRange(r);
  promptEl.focus();
  onPromptChanged();
}

function clearPrompt(el) { el.innerHTML = ''; onPromptChanged(); }

function numberChips(el) {
  let n = 0;
  for (const chip of el.querySelectorAll('.chip')) chip.querySelector('.n').textContent = ++n;
}

function onPromptChanged() {
  numberChips($('text-prompt'));
  numberChips($('img-prompt'));
  renderAll();
}

for (const id of ['text-prompt', 'img-prompt']) {
  const el = $(id);
  el.addEventListener('input', onPromptChanged);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (id === 'text-prompt' ? sendText : sendImage)(); }
  });
  el.addEventListener('paste', (e) => { // paste as plain text only
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
}

// ---------------------------------------------------------------------------
// TEXT MODE — processes 1–5
// ---------------------------------------------------------------------------
const doc = $('doc');

function textRoute() {
  const segs = readSegments($('text-prompt'));
  if (segmentsHaveRefs(segs)) return { p: 3, label: 'Edit with references' };
  if (state.span) return { p: 2, label: 'Rewrite selection' };
  if (!state.textHistory.current.trim()) return { p: 1, label: state.textKind === 'code' ? 'Generate code' : 'Generate text' };
  return { p: 4, label: 'Edit whole document' };
}

/** Commit manual typing in the document as a version (keeps undo coherent). */
function commitManualEdit() {
  if (!state.textDirty) return;
  state.textDirty = false;
  state.textHistory.push(doc.value, 'Manual edit');
}

async function sendText() {
  if (state.busy) return;
  commitManualEdit();
  const promptEl = $('text-prompt');
  const segs = readSegments(promptEl);
  const plain = segmentsToPlain(segs);
  if (!plain) return toast('Type an instruction first.');
  const route = textRoute();
  const text = state.textHistory.current;
  const kind = state.textKind;

  if (route.p === 1) {
    // Process 1: (text_instruction_1) -> [model generate]~ -> (text_1)
    const textInstruction = plain;
    await runGenerative('text', 'Generating…', async () => ({
      value: cleanDocument(await model('generate_text', composeGeneratePrompt(textInstruction, kind))),
      versionLabel: 'Generated',
    }));
  } else if (route.p === 2) {
    // Process 2: text_1 + span_1 + local_instruction_1 -> [tool compose] -> localized_prompt_1
    //            -> [model modify]~ -> replacement_1 -> [tool compose] -> text_2
    const span = { ...state.span };
    const localizedPrompt = composeLocalizedPrompt(text, span, plain);
    await runGenerative('text', 'Rewriting selection…', async () => {
      const replacement = cleanReplacement(await model('modify_text_local', localizedPrompt), span.text);
      const value = spliceReplacement(text, span, replacement);
      state.span = { start: span.start, end: span.start + replacement.length, text: replacement };
      return { value, versionLabel: 'Selection rewritten' };
    });
  } else if (route.p === 3) {
    // Process 3: text_2 + reference_instruction_1 + referents_1* -> [tool compose]
    //            -> referential_prompt_1 -> [model modify]~ -> text_3
    const referentialPrompt = composeReferentialPrompt(text, segs);
    await runGenerative('text', 'Editing with references…', async () => ({
      value: cleanDocument(await model('modify_text_referential', referentialPrompt)),
      versionLabel: 'Edited with references',
    }));
    state.span = null;
  } else {
    // Process 4: text_3 + global_instruction_1 -> [model modify]~ -> text_4
    const globalPrompt = composeGlobalPrompt(text, plain);
    await runGenerative('text', 'Rewriting document…', async () => ({
      value: cleanDocument(await model('modify_text_global', globalPrompt)),
      versionLabel: 'Whole document edited',
    }));
  }
  if (state.lastRun.text?.resultIndex != null) clearPrompt(promptEl);
}

// Process 5: [tool modify] undo / redo over saved text states.
function textUndo() { commitManualEdit(); state.textHistory.undo(); state.span = null; dropTextRefs(); renderAll(); }
function textRedo() { commitManualEdit(); state.textHistory.redo(); state.span = null; dropTextRefs(); renderAll(); }

function dropTextRefs() {
  const chips = $('text-prompt').querySelectorAll('.chip');
  if (chips.length) { chips.forEach((c) => c.remove()); toast('The document changed, so text references were removed from the prompt.'); }
  onPromptChanged();
}

// Human select: span_1 from the textarea selection.
function captureSpan() {
  if (state.busy) return;
  const { selectionStart: s, selectionEnd: e } = doc;
  state.span = s !== e ? { start: s, end: e, text: doc.value.slice(s, e) } : null;
  renderText();
}
doc.addEventListener('select', captureSpan);
doc.addEventListener('mouseup', () => setTimeout(captureSpan));
doc.addEventListener('keyup', captureSpan);
doc.addEventListener('input', () => {
  state.textDirty = true;
  state.span = null;
  if ($('text-prompt').querySelector('.chip')) dropTextRefs();
  renderText();
});
doc.addEventListener('change', () => { commitManualEdit(); renderText(); });
doc.addEventListener('scroll', () => ($('doc-backdrop').scrollTop = doc.scrollTop));

// Human select (process 3): drag the selected passage into the prompt.
doc.addEventListener('dragstart', (e) => {
  const { selectionStart: s, selectionEnd: en } = doc;
  if (s === en) return;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('application/x-systemx-ref', JSON.stringify({ kind: 'text', start: s, end: en, text: doc.value.slice(s, en) }));
});

function addTextRef(ref, x, y) {
  const promptEl = $('text-prompt');
  const existing = readSegments(promptEl).filter((s) => s.type === 'ref').map((s) => s.ref);
  if (existing.some((r) => rangesOverlap(r, ref))) return toast('That passage overlaps an existing reference.', true);
  commitManualEdit();
  insertChip(promptEl, ref, x, y);
}

const textPromptRow = $('text-prompt').parentElement;
textPromptRow.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('application/x-systemx-ref')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  textPromptRow.classList.add('drop-target');
});
textPromptRow.addEventListener('dragleave', () => textPromptRow.classList.remove('drop-target'));
textPromptRow.addEventListener('drop', (e) => {
  textPromptRow.classList.remove('drop-target');
  const data = e.dataTransfer.getData('application/x-systemx-ref');
  if (!data) return;
  e.preventDefault();
  addTextRef(JSON.parse(data), e.clientX, e.clientY);
});
// Plain text dropped from elsewhere should not land in the document as a move.
doc.addEventListener('drop', (e) => { if (e.dataTransfer.types.includes('application/x-systemx-ref')) e.preventDefault(); });

function renderText() {
  const text = state.textDirty ? doc.value : state.textHistory.current;
  if (!state.textDirty && doc.value !== text) doc.value = text;
  doc.readOnly = state.busy;
  $('doc').parentElement.classList.toggle('code', state.textKind === 'code');

  // Backdrop highlights: span (blue) and referenced passages (orange).
  const refs = readSegments($('text-prompt')).filter((s) => s.type === 'ref').map((s) => s.ref);
  const marks = [];
  if (state.span) marks.push({ ...state.span, cls: 'sel' });
  for (const r of refs) marks.push({ ...r, cls: 'ref' });
  marks.sort((a, b) => a.start - b.start);
  const bd = $('doc-backdrop');
  bd.textContent = '';
  let pos = 0;
  for (const m of marks) {
    if (m.start < pos) continue;
    bd.append(document.createTextNode(text.slice(pos, m.start)));
    const mk = document.createElement('mark');
    mk.className = m.cls;
    mk.textContent = text.slice(m.start, m.end);
    bd.append(mk);
    pos = m.end;
  }
  bd.append(document.createTextNode(text.slice(pos) + '\n'));
  bd.scrollTop = doc.scrollTop;

  const route = textRoute();
  const routeEl = $('text-route');
  routeEl.textContent = route.label;
  routeEl.classList.toggle('refs', route.p === 3);

  const ctx = $('text-context');
  ctx.textContent = '';
  if (state.span) {
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = `Selection: “${state.span.text.replace(/\s+/g, ' ')}”`;
    const refBtn = button('⤵ Reference in prompt', () => addTextRef({ kind: 'text', ...state.span }));
    const clr = button('Clear selection', () => { state.span = null; doc.setSelectionRange(doc.selectionEnd, doc.selectionEnd); renderText(); });
    ctx.append(pill, refBtn, clr);
  } else if (text.trim()) {
    ctx.append('Select a passage to edit just that part · drag selected text into the prompt to reference it · or type an instruction for the whole document.');
  } else {
    ctx.append('Describe the document you want; choose Prose or Code above.');
  }

  const h = state.textHistory;
  $('text-undo').disabled = state.busy || !h.canUndo();
  $('text-redo').disabled = state.busy || !h.canRedo();
  const lr = state.lastRun.text;
  $('text-regen').disabled = state.busy || !lr || (lr.resultIndex !== null && lr.resultIndex !== h.index);
  $('text-send').disabled = state.busy;
  $('text-prompt').contentEditable = String(!state.busy);
  $('text-new').disabled = state.busy || !text;
  $('text-version').textContent = `version ${h.index} of ${h.entries.length - 1}${h.currentLabel ? ' · ' + h.currentLabel : ''}`;
  for (const b of $('text-kind').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.kind === state.textKind));
}

$('text-undo').onclick = textUndo;
$('text-redo').onclick = textRedo;
$('text-regen').onclick = () => regenerate('text');
$('text-send').onclick = sendText;
$('text-new').onclick = () => { commitManualEdit(); state.textHistory.push('', 'New document'); state.span = null; dropTextRefs(); renderAll(); $('text-prompt').focus(); };
$('text-kind').onclick = (e) => { const k = e.target.dataset?.kind; if (k) { state.textKind = k; renderText(); } };

// ---------------------------------------------------------------------------
// IMAGE MODE — processes 6–9
// ---------------------------------------------------------------------------
const canvas = $('canvas');
const overlay = $('overlay');
const wrap = $('canvas-wrap');

function svgRoot() { return canvas.querySelector('svg'); }

/** tool translate: svg -> drawing (render the code as a vector image). */
function renderDrawing(svg) {
  if (canvas.dataset.svg === svg) return;
  canvas.dataset.svg = svg;
  if (!svg) { canvas.innerHTML = '<div class="empty">Describe an image in the prompt below to draw it.</div>'; return; }
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  canvas.replaceChildren(document.importNode(parsed.documentElement, true));
}

/** Validate generated SVG before it is committed (handles ~ output). */
function validateSvg(svg) {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (parsed.querySelector('parsererror') || parsed.documentElement.nodeName.toLowerCase() !== 'svg') {
    throw new Error('The model returned SVG that does not parse. Try Regenerate.');
  }
  return svg;
}

function imageRoute() {
  const segs = readSegments($('img-prompt'));
  if (state.pendingCommand) return { p: 9, label: `Command: pick ${state.pendingCommand.locations.length + 1} of ${state.pendingCommand.command.slots}` };
  if (segmentsHaveRefs(segs)) return { p: 8, label: 'Edit with references' };
  if (state.shapes.length) return { p: 7, label: `Edit ${state.shapes.length} selected` };
  return { p: 6, label: 'Draw new image' };
}

async function runSvgModify(promptText, label, versionLabel) {
  await runGenerative('image', label, async () => ({
    value: validateSvg(prepareSvg(await model('modify_svg', promptText))),
    versionLabel,
  }));
}

async function sendImage() {
  if (state.busy) return;
  const promptEl = $('img-prompt');
  const segs = readSegments(promptEl);
  const plain = segmentsToPlain(segs);
  if (state.pendingCommand) return toast('Finish picking the command’s references on the image, or press Esc.');
  if (!plain) return toast('Type an instruction first.');
  const route = imageRoute();
  const svg = state.svgHistory.current;

  if (route.p === 6) {
    // Process 6: image_instruction_1 -> [model generate]~ -> svg_1 -> [tool modify] -> svg_2 -> [tool translate] -> drawing_1
    await runGenerative('image', 'Drawing…', async () => ({
      value: validateSvg(prepareSvg(await model('generate_svg', composeImagePrompt(plain)))),
      versionLabel: 'Generated',
    }));
    state.shapes = [];
  } else if (route.p === 7) {
    // Process 7: svg_2 + shapes_1* + image_edit_instruction_1 -> [tool compose] -> image_edit_prompt_1 -> [model modify]~ -> svg_3
    const imageEditPrompt = composeImageEditPrompt(svg, state.shapes, plain);
    await runSvgModify(imageEditPrompt, 'Editing selection…', `Edited ${state.shapes.map((s) => '#' + s).join(' ')}`);
  } else {
    // Process 8: svg_3 + draw_instruction_1 + locations_1* -> [tool compose] -> svg_prompt_1 -> [model modify]~ -> svg_4
    const drawInstruction = segs;
    const svgPrompt = composeSvgPrompt(svg, drawInstruction);
    await runSvgModify(svgPrompt, 'Editing with references…', 'Edited with references');
    if (state.lastRun.image?.resultIndex != null) {
      // Process 9, first step: [tool translate] draw_instruction_1 -> command_1
      state.lastDrawInstruction = drawInstruction;
      addCommand(abstractCommand(drawInstruction));
    }
  }
  if (state.lastRun.image?.resultIndex != null) clearPrompt(promptEl);
}

// ---- reusable commands (process 9) ----
function loadCommands() {
  try { return JSON.parse(localStorage.getItem('systemx.commands') || '[]'); } catch { return []; }
}
function saveCommands() { localStorage.setItem('systemx.commands', JSON.stringify(state.commands)); }
function addCommand(cmd) {
  if (state.commands.some((c) => c.id === cmd.id)) return;
  state.commands.push(cmd);
  saveCommands();
  toast(`Saved command “${cmd.name}” to the toolbar.`);
}
function activateCommand(cmd) {
  if (state.busy || !state.svgHistory.current) return;
  state.pendingCommand = state.pendingCommand?.command.id === cmd.id ? null : { command: cmd, locations: [] };
  state.shapes = [];
  renderAll();
}
async function pickCommandLocation(ref) {
  // Process 9: [human select] locations_2*
  const pc = state.pendingCommand;
  pc.locations.push(ref);
  if (pc.locations.length < pc.command.slots) return renderAll();
  // [tool compose] command_1 + locations_2* -> reused_prompt_1 ; [model modify]~ -> svg_5
  state.pendingCommand = null;
  const reusedPrompt = composeSvgPrompt(state.svgHistory.current, fillCommand(pc.command, pc.locations));
  await runSvgModify(reusedPrompt, `Running “${pc.command.name}”…`, `Command: ${pc.command.name}`);
}

function renderCommands() {
  const box = $('commands');
  box.textContent = '';
  if (!state.commands.length) {
    box.innerHTML = '<span class="muted">Prompts with dragged references become reusable commands here.</span>';
    return;
  }
  for (const cmd of state.commands) {
    const b = document.createElement('button');
    b.className = 'cmd-btn' + (state.pendingCommand?.command.id === cmd.id ? ' active' : '');
    b.title = `Run: ${cmd.name} — then click ${cmd.slots} object(s) or spot(s) on the image`;
    b.disabled = state.busy || !state.svgHistory.current;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = '▶ ' + cmd.name;
    const x = document.createElement('span');
    x.className = 'x';
    x.textContent = '×';
    x.title = 'Delete command';
    x.onclick = (e) => {
      e.stopPropagation();
      state.commands = state.commands.filter((c) => c.id !== cmd.id);
      if (state.pendingCommand?.command.id === cmd.id) state.pendingCommand = null;
      saveCommands();
      renderAll();
    };
    b.append(name, x);
    b.onclick = () => activateCommand(cmd);
    box.append(b);
  }
}

// ---- canvas interaction: select (P7), drag references (P8), pick slots (P9) ----
function hitTest(clientX, clientY, target, forcePoint) {
  const root = svgRoot();
  if (!root) return null;
  if (!forcePoint) {
    let el = target instanceof Element ? target.closest('[id]') : null;
    if (el && el !== root && root.contains(el) && !el.closest('defs')) {
      return { kind: 'element', id: el.id, tag: el.tagName.toLowerCase() };
    }
  }
  const ctm = root.getScreenCTM();
  if (!ctm) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
  const vb = root.viewBox?.baseVal;
  const clamp = (v, lo, len) => (vb && vb.width ? Math.min(Math.max(v, lo), lo + len) : v);
  return { kind: 'point', x: Math.round(clamp(p.x, vb?.x, vb?.width)), y: Math.round(clamp(p.y, vb?.y, vb?.height)) };
}

let drag = null;
wrap.addEventListener('pointerdown', (e) => {
  if (state.busy || e.button !== 0 || !svgRoot()) return;
  const ref = hitTest(e.clientX, e.clientY, e.target, e.altKey);
  if (!ref) return;
  drag = { x: e.clientX, y: e.clientY, ref, shift: e.shiftKey, moved: false };
  wrap.setPointerCapture(e.pointerId);
});
wrap.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6 && !state.pendingCommand) {
    drag.moved = true;
    const g = $('ghost');
    g.textContent = refLabel(drag.ref);
    g.hidden = false;
  }
  if (drag.moved) {
    const g = $('ghost');
    g.style.left = e.clientX + 12 + 'px';
    g.style.top = e.clientY + 8 + 'px';
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.prompt-row');
    $('img-prompt').parentElement.classList.toggle('drop-target', over === $('img-prompt').parentElement);
  }
});
wrap.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  $('ghost').hidden = true;
  $('img-prompt').parentElement.classList.remove('drop-target');
  if (d.moved) {
    // Process 8: [human select] locations_1* by dragging into the prompt
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.prompt-row');
    if (over === $('img-prompt').parentElement) insertChip($('img-prompt'), d.ref, e.clientX, e.clientY);
    return;
  }
  if (state.pendingCommand) return void pickCommandLocation(d.ref);
  // Process 7: [human select] shapes_1*
  if (d.ref.kind === 'element') {
    if (d.shift) state.shapes = state.shapes.includes(d.ref.id) ? state.shapes.filter((s) => s !== d.ref.id) : [...state.shapes, d.ref.id];
    else state.shapes = state.shapes.length === 1 && state.shapes[0] === d.ref.id ? [] : [d.ref.id];
  } else if (!d.shift) state.shapes = [];
  renderAll();
});
wrap.addEventListener('pointercancel', () => { drag = null; $('ghost').hidden = true; });

function relRect(el) {
  const a = el.getBoundingClientRect();
  const b = wrap.getBoundingClientRect();
  return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
}

function renderOverlay() {
  const NS = 'http://www.w3.org/2000/svg';
  overlay.textContent = '';
  const root = svgRoot();
  if (!root) return;
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    overlay.append(n);
    return n;
  };
  for (const id of state.shapes) {
    const el = root.querySelector(`[id="${CSS.escape(id)}"]`);
    if (!el) continue;
    const r = relRect(el);
    add('rect', { x: r.x - 3, y: r.y - 3, width: r.w + 6, height: r.h + 6, class: 'selbox' });
  }
  const refs = [...readSegments($('img-prompt')).filter((s) => s.type === 'ref').map((s) => s.ref),
    ...(state.pendingCommand?.locations || [])];
  const b = wrap.getBoundingClientRect();
  refs.forEach((ref, i) => {
    let x, y;
    if (ref.kind === 'element') {
      const el = root.querySelector(`[id="${CSS.escape(ref.id)}"]`);
      if (!el) return;
      const r = relRect(el);
      add('rect', { x: r.x - 2, y: r.y - 2, width: r.w + 4, height: r.h + 4, class: 'refbox' });
      x = r.x - 2; y = r.y - 2;
    } else {
      const p = new DOMPoint(ref.x, ref.y).matrixTransform(root.getScreenCTM());
      x = p.x - b.left; y = p.y - b.top;
      add('circle', { cx: x, cy: y, r: 5, class: 'pt' });
    }
    add('rect', { x: x - 9, y: y - 9, width: 18, height: 18, rx: 9, class: 'reftag-bg' });
    add('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'reftag' }, String(i + 1));
  });
}

function highlightSvg(code, ids) {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Single pass over tags so inserted markup is never re-highlighted.
  return code.replace(/<[^>]*>|[^<]+/g, (tok) => {
    if (!tok.startsWith('<')) return esc(tok);
    const m = tok.match(/^<(\/?)([\w:-]+)([\s\S]*?)(\/?)>$/);
    if (!m) return esc(tok);
    const attrs = esc(m[3]).replace(/([\w:-]+)=("[^"]*"|'[^']*')/g, (_, a, v) => {
      const hl = a === 'id' && ids.includes(v.slice(1, -1)) ? ' hl' : '';
      return `<span class="a">${a}</span>=<span class="v${hl}">${v}</span>`;
    });
    return `&lt;${m[1]}<span class="t">${m[2]}</span>${attrs}${m[4]}&gt;`;
  });
}

function renderImage() {
  const svg = state.svgHistory.current;
  renderDrawing(svg);
  // drop selections for elements that no longer exist
  const root = svgRoot();
  state.shapes = state.shapes.filter((id) => root?.querySelector(`[id="${CSS.escape(id)}"]`));
  canvas.classList.toggle('picking', !!state.pendingCommand);
  requestAnimationFrame(renderOverlay);

  const code = $('svg-code');
  code.hidden = !$('show-code').checked;
  code.innerHTML = svg ? highlightSvg(svg, state.shapes) : '<span class="muted">SVG code appears here.</span>';

  const route = imageRoute();
  $('img-route').textContent = route.label;
  $('img-route').classList.toggle('refs', route.p === 8 || route.p === 9);

  const ctx = $('img-context');
  ctx.textContent = '';
  if (state.pendingCommand) {
    const pc = state.pendingCommand;
    const pill = document.createElement('span');
    pill.className = 'pill cmd';
    pill.textContent = `“${pc.command.name}” — click object or spot ${pc.locations.length + 1} of ${pc.command.slots} on the image (Alt-click = exact spot)`;
    ctx.append(pill, button('Cancel (Esc)', () => { state.pendingCommand = null; renderAll(); }));
  } else if (state.shapes.length) {
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = `Selected: ${state.shapes.map((s) => '#' + s).join(', ')}`;
    ctx.append(pill, button('Clear selection', () => { state.shapes = []; renderAll(); }));
  } else if (svg) {
    ctx.append('Click a shape to select it (Shift = multiple) · drag a shape or an empty spot into the prompt to reference it (hold Alt to reference a spot on a shape).');
  } else {
    ctx.append('Describe an image to draw.');
  }

  const h = state.svgHistory;
  $('img-undo').disabled = state.busy || !h.canUndo();
  $('img-redo').disabled = state.busy || !h.canRedo();
  const lr = state.lastRun.image;
  $('img-regen').disabled = state.busy || !lr || (lr.resultIndex !== null && lr.resultIndex !== h.index);
  $('img-send').disabled = state.busy || !!state.pendingCommand;
  $('img-prompt').contentEditable = String(!state.busy);
  $('img-version').textContent = `version ${h.index} of ${h.entries.length - 1}${h.currentLabel ? ' · ' + h.currentLabel : ''}`;
  renderCommands();
}

function imageUndoRedo(dir) {
  dir < 0 ? state.svgHistory.undo() : state.svgHistory.redo();
  state.pendingCommand = null;
  renderAll();
}
$('img-undo').onclick = () => imageUndoRedo(-1);
$('img-redo').onclick = () => imageUndoRedo(1);
$('img-regen').onclick = () => regenerate('image');
$('img-send').onclick = sendImage;
$('show-code').onchange = renderImage;
new ResizeObserver(() => renderOverlay()).observe(wrap);

// ---------------------------------------------------------------------------
// shell
// ---------------------------------------------------------------------------
function button(label, onclick) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onclick;
  return b;
}

let toastTimer;
function toast(msg, error = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (error ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), error ? 6000 : 3000);
}

function setMode(mode) {
  state.mode = mode;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.mode === mode));
  $('text-mode').hidden = mode !== 'text';
  $('image-mode').hidden = mode !== 'image';
  renderAll();
}
document.querySelector('.tabs').onclick = (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); };

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.pendingCommand) { state.pendingCommand = null; renderAll(); return; }
  const inField = e.target === doc || e.target.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inField && !state.busy) {
    e.preventDefault();
    const redo = e.shiftKey;
    if (state.mode === 'text') (redo ? textRedo : textUndo)();
    else imageUndoRedo(redo ? 1 : -1);
  }
});

function renderAll() {
  renderText();
  renderImage();
}
renderAll();
