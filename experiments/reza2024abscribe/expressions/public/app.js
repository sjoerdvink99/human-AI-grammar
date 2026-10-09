// UI for System X. Names follow the design's identifiers; each handler notes its step.
import * as core from './core.js';

const $ = (s) => document.querySelector(s);
const ZWSP = '​';
const STORE = 'system-x-state-v1';

// ---------------------------------------------------------------- state
let state = load();
let lastCursor = core.docLength(state.document); // insertion point for P2
let focusedField = null;                          // field shown in the variation panel
let targetVar = null;                             // target_text: id of the targeted variation
const pending = {};                               // fieldId -> number of in-flight model calls

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && Array.isArray(s.document)) { const st = { ...core.emptyState(), ...s }; core.pruneFields(st); return st; }
  } catch {}
  return core.emptyState();
}
const save = () => localStorage.setItem(STORE, JSON.stringify(state));

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 6000);
}
function status(el, msg, busy = false) { el.textContent = msg; el.classList.toggle('busy', busy); }

// ---------------------------------------------------------------- editor <-> document
const editor = $('#editor');

function parseNodes(root) {
  const out = [];
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out.push({ type: 'text', text: c.nodeValue.replaceAll(ZWSP, '') });
      else if (c.nodeType !== Node.ELEMENT_NODE) continue;
      else if (c.dataset.fieldId) out.push({ type: 'field', id: c.dataset.fieldId });
      else if (c.tagName === 'BR') out.push({ type: 'text', text: '\n' });
      else if (c.tagName === 'DIV' || c.tagName === 'P') {
        const last = out[out.length - 1];
        if (last && !(last.type === 'text' && last.text.endsWith('\n'))) out.push({ type: 'text', text: '\n' });
        walk(c);
      } else walk(c);
    }
  };
  walk(root);
  return core.normalize(out);
}

function renderDocument() {
  editor.innerHTML = '';
  const doc = state.document;
  if (doc[0]?.type === 'field') editor.append(ZWSP);
  for (const s of doc) {
    if (s.type === 'text') { editor.append(s.text); continue; }
    const f = state.fields[s.id];
    const span = document.createElement('span');
    span.className = 'field' + (s.id === focusedField ? ' focused' : '');
    span.contentEditable = 'false';
    span.dataset.fieldId = s.id;
    span.append(document.createTextNode(core.activeText(state, s.id)));
    const n = document.createElement('sup');
    n.className = 'count';
    n.textContent = f ? f.variations.length : '';
    span.append(n);
    span.title = 'Click to see variations';
    editor.append(span);
  }
  const last = doc[doc.length - 1];
  if (last.type === 'field' || (last.type === 'text' && last.text.endsWith('\n'))) editor.append(ZWSP);
}

/** Linear offset of a DOM boundary inside the editor. */
function offsetOf(container, offset) {
  const r = document.createRange();
  r.setStart(editor, 0);
  r.setEnd(container, offset);
  return core.docLength(parseNodes(r.cloneContents()));
}

function setCaret(pos) {
  let acc = 0;
  for (const n of editor.childNodes) {
    const len = n.nodeType === Node.TEXT_NODE ? n.nodeValue.replaceAll(ZWSP, '').length : 1;
    if (n.nodeType === Node.TEXT_NODE && pos <= acc + len) {
      const sel = getSelection(); const r = document.createRange();
      r.setStart(n, Math.min(n.nodeValue.length, pos - acc + (n.nodeValue.startsWith(ZWSP) ? 1 : 0)));
      r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
      return;
    }
    acc += len;
  }
}

const inField = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('.field');

/** selected_text: the current editor selection as linear offsets. */
function getDocSelection() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!editor.contains(r.commonAncestorContainer)) return null;
  if (inField(r.startContainer) || inField(r.endContainer)) throw new Error('The selection overlaps an existing variation field.');
  return { start: offsetOf(r.startContainer, r.startOffset), end: offsetOf(r.endContainer, r.endOffset), collapsed: r.collapsed };
}

// Remember the caret (insertion point for P2). selectionchange alone lags behind fast typing.
function rememberCursor() {
  try { const s = getDocSelection(); if (s && s.collapsed) lastCursor = s.start; } catch {}
}
editor.addEventListener('input', () => { state.document = parseNodes(editor); save(); rememberCursor(); });
for (const ev of ['keyup', 'mouseup', 'blur']) editor.addEventListener(ev, rememberCursor);
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); }
});
editor.addEventListener('paste', (e) => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
document.addEventListener('selectionchange', rememberCursor);
editor.addEventListener('click', (e) => {
  const f = e.target.closest('.field');
  if (f) focusField(f.dataset.fieldId);
});

// ---------------------------------------------------------------- P1: draft (specify -> generate~ -> modify prompt, loop)
const draftPromptEl = $('#draft-prompt');
draftPromptEl.value = state.draftPrompt;
draftPromptEl.addEventListener('input', () => { state.draftPrompt = draftPromptEl.value; save(); }); // [human specify] / [human modify]

$('#draft-generate').addEventListener('click', async () => {             // [model generate]~
  const draftPrompt = draftPromptEl.value.trim();
  if (!draftPrompt) return toast('Write a prompt first.');
  const btn = $('#draft-generate'); btn.disabled = true;
  status($('#draft-status'), 'Generating…', true);
  try {
    const { text } = await api('/api/draft', { document: core.documentToText(state, { cursor: lastCursor }), draftPrompt });
    state.draftRounds.push({ prompt: draftPrompt, text });
    state.draftIndex = state.draftRounds.length - 1;
    save(); renderDraft();
    status($('#draft-status'), '');
  } catch (e) { status($('#draft-status'), ''); toast('Draft failed: ' + e.message); }
  finally { btn.disabled = false; }
});

function renderDraft() {
  const r = state.draftRounds[state.draftIndex];
  $('#draft-candidate-wrap').hidden = !r;
  $('#draft-generate').textContent = r ? 'Regenerate' : 'Generate';
  if (r) { $('#draft-candidate').textContent = r.text; $('#draft-round').textContent = `(round ${state.draftIndex + 1})`; }
  const hist = $('#draft-rounds'); hist.innerHTML = '';
  $('#draft-history').hidden = state.draftRounds.length < 2;
  state.draftRounds.forEach((d, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<b></b><br>`; li.querySelector('b').textContent = d.prompt;
    li.append(d.text.slice(0, 120) + (d.text.length > 120 ? '…' : ''));
    li.title = 'Show this round again';
    li.addEventListener('click', () => { state.draftIndex = i; draftPromptEl.value = state.draftPrompt = d.prompt; save(); renderDraft(); });
    hist.append(li);
  });
}

$('#draft-discard').addEventListener('click', () => { state.draftIndex = -1; save(); renderDraft(); });

// ---------------------------------------------------------------- P2: select accepted_text -> tool compose
$('#draft-insert').addEventListener('mousedown', (e) => e.preventDefault()); // keep candidate selection
$('#draft-insert').addEventListener('click', () => {
  const r = state.draftRounds[state.draftIndex]; if (!r) return;
  const sel = getSelection();
  const cand = $('#draft-candidate');
  let accepted = r.text;                                                   // [human select]
  if (sel.rangeCount && !sel.isCollapsed && cand.contains(sel.getRangeAt(0).commonAncestorContainer)) accepted = sel.toString();
  const needsSpace = lastCursor > 0 && !/\s$/.test(core.documentToText(state).slice(0, lastCursor)) && !/^\s/.test(accepted);
  lastCursor = core.insertText(state, lastCursor, (needsSpace ? ' ' : '') + accepted); // [tool compose]
  save(); renderDocument(); editor.focus(); setCaret(lastCursor);
  status($('#doc-status'), 'Inserted AI text.');
});

// ---------------------------------------------------------------- P3: select -> tool modify -> tool expand -> human modify
$('#make-field').addEventListener('mousedown', (e) => e.preventDefault());
$('#make-field').addEventListener('click', () => {
  try {
    const s = getDocSelection();                                           // [human select]
    if (!s || s.collapsed) return toast('Select some text in the document first.');
    const { fieldId, originalVariation } = core.createField(state, s.start, s.end); // [tool modify]
    core.expandVariations(state, fieldId, originalVariation);              // [tool expand]
    save(); focusField(fieldId);
    targetVar = state.fields[fieldId].variations[1].id;
    renderVariations();
    $('#var-list textarea:last-of-type')?.focus();
  } catch (e) { toast(e.message); }
});

function focusField(id) {
  focusedField = id;
  const f = state.fields[id];
  targetVar = f?.variations[f.active]?.id ?? null;
  renderDocument(); renderVariations();
}

function updateFieldSpan(fieldId) {
  const span = editor.querySelector(`[data-field-id="${fieldId}"]`);
  if (!span) return;
  span.firstChild.nodeValue = core.activeText(state, fieldId);
  span.querySelector('.count').textContent = state.fields[fieldId].variations.length;
}

function renderVariations() {
  const f = focusedField && state.fields[focusedField];
  $('#var-empty').hidden = !!f; $('#var-body').hidden = !f;
  if (!f) return;
  const list = $('#var-list'); list.innerHTML = '';
  f.variations.forEach((v, i) => {
    const card = document.createElement('div');
    card.className = 'card' + (i === f.active ? ' active' : '') + (v.id === targetVar ? ' target' : '');
    const mod = v.modifierId && state.modifiers.find((m) => m.id === v.modifierId);
    card.innerHTML = `<div class="meta"><span>#${i + 1}</span><span class="badge ${v.source}">${v.source === 'ai' ? 'AI' : v.source}</span><span class="why"></span><span class="spacer"></span>${i === f.active ? '<span>in document</span>' : ''}</div>
      <textarea rows="3"></textarea>
      <div class="actions"><button data-a="use">Use in document</button><button data-a="target">Target for AI</button><button data-a="del" class="ghost">Delete</button></div>`;
    card.querySelector('.why').textContent = v.source === 'ai' ? `← ${mod ? mod.label : v.instruction || ''}` : '';
    const ta = card.querySelector('textarea');
    ta.value = v.text;
    ta.addEventListener('input', () => {                                    // P3 [human modify]
      core.updateVariation(state, focusedField, v.id, ta.value); save();
      if (i === f.active) updateFieldSpan(focusedField);
    });
    ta.addEventListener('focus', () => setTarget(v.id));
    card.querySelector('[data-a=use]').addEventListener('click', () => {  // P4 [human select] -> [tool modify]
      core.chooseVariation(state, focusedField, i); save(); renderDocument(); renderVariations();
    });
    card.querySelector('[data-a=target]').addEventListener('click', () => setTarget(v.id)); // P5/P6 [human select]
    const del = card.querySelector('[data-a=del]');
    del.disabled = f.variations.length <= 1;
    del.addEventListener('click', () => {
      core.removeVariation(state, focusedField, v.id); save(); renderDocument(); renderVariations();
    });
    list.append(card);
  });
  for (let k = 0; k < (pending[focusedField] || 0); k++) {
    const p = document.createElement('div'); p.className = 'card pending'; p.innerHTML = '<span class="status busy">AI is writing a variation…</span>'; list.append(p);
  }
  renderModifierButtons();
}

function setTarget(id) {
  if (targetVar === id) return;
  targetVar = id;
  document.querySelectorAll('#var-list .card').forEach((c, i) => c.classList.toggle('target', state.fields[focusedField].variations[i]?.id === id));
}

$('#var-add').addEventListener('click', () => {                           // P3 [human modify]
  const v = core.addVariation(state, focusedField, '', 'human'); targetVar = v.id;
  save(); updateFieldSpan(focusedField); renderVariations();
  [...document.querySelectorAll('#var-list textarea')].at(-1)?.focus();
});

// ---------------------------------------------------------------- P5: target + instruction -> model modify~ -> compose -> label~ -> compose modifier
async function runModify(fieldId, instruction, modifierId) {
  const f = state.fields[fieldId];
  const target = f.variations.find((v) => v.id === targetVar) || f.variations[f.active];
  if (!target.text.trim()) throw new Error('The targeted variation is empty.');
  pending[fieldId] = (pending[fieldId] || 0) + 1; renderVariations();
  try {
    const { text } = await api('/api/modify', {
      document: core.documentToText(state, { markField: fieldId }),
      variations: f.variations.map((v) => v.text),
      target: target.text,
      instruction,
    });
    return core.addVariation(state, fieldId, text, 'ai', { instruction, modifierId }); // [tool compose]
  } finally {
    pending[fieldId]--; save();
    if (fieldId === focusedField) renderVariations();
    updateFieldSpan(fieldId);
  }
}

$('#modifier-instruction').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#modifier-run').click(); });
$('#modifier-run').addEventListener('click', async () => {
  const input = $('#modifier-instruction');
  const instruction = input.value.trim();                                  // [human specify]
  if (!instruction) return toast('Type an instruction first.');
  const fieldId = focusedField;
  input.value = '';
  let v;
  try { v = await runModify(fieldId, instruction); }                       // [model modify]~ + [tool compose]
  catch (e) { input.value = instruction; return toast('Rewrite failed: ' + e.message); }
  let label;
  try { ({ label } = await api('/api/label', { instruction })); }          // [model generate]~
  catch { label = core.fallbackLabel(instruction); }
  const m = core.createModifier(state, instruction, label);                // [tool compose] -> modifier_1
  v.modifierId = m.id;
  save(); renderVariations(); renderLibrary();
});

// ---------------------------------------------------------------- P6: select target -> model modify~ (with saved modifier) -> compose
function renderModifierButtons() {
  const box = $('#modifier-buttons'); box.innerHTML = '';
  for (const m of state.modifiers) {
    const b = document.createElement('button');
    b.className = 'mod-btn'; b.textContent = m.label; b.title = m.instruction;
    b.addEventListener('click', async () => {
      try { await runModify(focusedField, m.instruction, m.id); }
      catch (e) { toast(`${m.label} failed: ` + e.message); }
    });
    box.append(b);
  }
}

// ---------------------------------------------------------------- P7: human modify modifier_1 -> modifier_2
function renderLibrary() {
  const ul = $('#modifier-library'); ul.innerHTML = '';
  $('#modifier-empty').hidden = state.modifiers.length > 0;
  for (const m of state.modifiers) {
    const li = document.createElement('li');
    li.innerHTML = `<input aria-label="Label" /><textarea rows="2" aria-label="Instruction"></textarea><div class="row"><button class="ghost">Delete</button></div>`;
    const [lab, ins] = [li.querySelector('input'), li.querySelector('textarea')];
    lab.value = m.label; ins.value = m.instruction;
    lab.addEventListener('input', () => { core.updateModifier(state, m.id, { label: lab.value }); save(); renderModifierButtons(); });
    ins.addEventListener('input', () => { core.updateModifier(state, m.id, { instruction: ins.value }); save(); renderModifierButtons(); });
    li.querySelector('button').addEventListener('click', () => { core.deleteModifier(state, m.id); save(); renderLibrary(); renderModifierButtons(); });
    ul.append(li);
  }
}

// ---------------------------------------------------------------- misc
$('#new-doc').addEventListener('click', () => {
  if (!confirm('Start a new document? Modifiers are kept.')) return;
  const mods = state.modifiers;
  state = core.emptyState(); state.modifiers = mods;
  focusedField = null; targetVar = null; lastCursor = 0; draftPromptEl.value = '';
  save(); renderAll();
});

function renderAll() { renderDocument(); renderDraft(); renderVariations(); renderLibrary(); }
renderAll();
