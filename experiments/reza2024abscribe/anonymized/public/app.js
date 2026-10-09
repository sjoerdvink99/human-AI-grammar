// UI for System X. Each handler names the design step it implements (P<process> [actor op]).
import {
  createState, normalize, docToPlain, segmentText, insertText, makeField, setActive, updateVariation,
  deleteVariation, addVariation, dissolveField, makeModifier, updateModifier, deleteModifier, uid,
} from './state.js';

const STORAGE_KEY = 'system-x-state-v1';
const SAMPLE =
  'Our team spent the last quarter rebuilding the onboarding flow. New users now reach their first finished project in half the time. ' +
  'We think this is the most important change we have shipped this year.\n\nNext, we will focus on collaboration features.';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let state = load();
const ui = {
  fieldId: null, // field whose variations are shown
  selectedVar: null, // r9: variation selected as model input
  docSel: null, // r5: {start, end} selected in the editor
  caret: null, // insertion point for P2
  round: state.generation.rounds.length - 1, // which r3 round is shown
  busy: new Set(),
  editingMod: null,
  fresh: null,
};

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && Array.isArray(s.doc)) return s;
  } catch {}
  return createState(SAMPLE);
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
function status(msg, error = false) {
  const el = $('status');
  el.textContent = msg;
  el.className = 'status' + (error ? ' error' : '');
}
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/* ---------------- editor (r1) ---------------- */

const editor = $('editor');
editor.contentEditable = 'plaintext-only';
if (editor.contentEditable !== 'plaintext-only') editor.contentEditable = 'true';

function renderEditor() {
  editor.textContent = '';
  for (const seg of state.doc) {
    if (seg.type === 'text') editor.append(document.createTextNode(seg.text));
    else {
      const f = state.fields[seg.id];
      const span = document.createElement('span');
      span.className = 'field' + (seg.id === ui.fieldId ? ' current' : '');
      span.contentEditable = 'false';
      span.dataset.field = seg.id;
      span.dataset.count = f.variations.length;
      span.title = `${f.variations.length} variations — click to view`;
      span.textContent = segmentText(state, seg);
      editor.append(span);
    }
  }
}

/** Read segments back from the editor DOM (inverse of renderEditor, tolerant of browser markup). */
function readEditor(root) {
  const out = [];
  const pushText = (t) => out.push({ type: 'text', text: t });
  const endsWithNewline = () => {
    const last = out[out.length - 1];
    return !last || (last.type === 'text' && last.text.endsWith('\n'));
  };
  (function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) pushText(child.nodeValue);
      else if (child.nodeType !== Node.ELEMENT_NODE) continue;
      else if (child.dataset?.field) out.push({ type: 'field', id: child.dataset.field });
      else if (child.tagName === 'BR') pushText('\n');
      else if (child.tagName === 'DIV' || child.tagName === 'P') {
        if (!endsWithNewline()) pushText('\n');
        walk(child);
      } else walk(child);
    }
  })(root);
  return out;
}

/** Flat text offset of a DOM point inside the editor; {inField} if the point lies inside a field. */
function offsetOf(container, offset) {
  const el = container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement;
  const fieldEl = el?.closest('.field');
  if (fieldEl && editor.contains(fieldEl)) return { inField: fieldEl.dataset.field };
  const r = document.createRange();
  r.setStart(editor, 0);
  r.setEnd(container, offset);
  const frag = document.createElement('div');
  frag.append(r.cloneContents());
  const segs = readEditor(frag);
  return { offset: segs.reduce((n, s) => n + segmentText(state, s).length, 0) };
}

editor.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    document.execCommand('insertText', false, '\n');
  }
});

// P3 [human modify] on r1: typing in the document.
editor.addEventListener('input', () => {
  const before = Object.keys(state.fields).length;
  state.doc = readEditor(editor);
  normalize(state);
  save();
  if (Object.keys(state.fields).length !== before) {
    if (!state.fields[ui.fieldId]) ui.fieldId = ui.selectedVar = null;
    renderSide();
  }
});

// Open a field's variations by clicking it.
editor.addEventListener('click', (e) => {
  const f = e.target.closest('.field');
  if (f) selectField(f.dataset.field);
});

document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  if (!sel.rangeCount || !editor.contains(sel.anchorNode) || !editor.contains(sel.focusNode)) {
    return;
  }
  const a = offsetOf(sel.anchorNode, sel.anchorOffset);
  const b = offsetOf(sel.focusNode, sel.focusOffset);
  if (a.offset != null) ui.caret = b.offset ?? a.offset;
  // r5: a non-empty selection made only of plain text
  ui.docSel = !sel.isCollapsed && a.offset != null && b.offset != null && a.offset !== b.offset
    ? { start: Math.min(a.offset, b.offset), end: Math.max(a.offset, b.offset) }
    : null;
  $('make-field').disabled = !ui.docSel;
});

/* ---------------- P3: create a variation field ---------------- */

$('make-field').addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor selection
$('make-field').addEventListener('click', () => {
  if (!ui.docSel) return;
  try {
    // [tool modify] r1_2 + r5 -> r1_3 + r6, then [tool expand] r6 -> r7*
    const { fieldId } = makeField(state, ui.docSel.start, ui.docSel.end);
    ui.docSel = null;
    $('make-field').disabled = true;
    save();
    selectField(fieldId);
    const f = state.fields[fieldId];
    ui.selectedVar = f.variations[1].id;
    renderSide();
    status('Variation field created. Edit the copy, or rewrite it with AI.');
  } catch (err) {
    status(err.message, true);
  }
});

function selectField(id) {
  ui.fieldId = id;
  const f = state.fields[id];
  if (f && !f.variations.some((v) => v.id === ui.selectedVar)) ui.selectedVar = f.variations[f.active].id;
  renderEditor();
  renderSide();
}

/* ---------------- P1 / P2: generate and insert ---------------- */

$('prompt').value = state.generation.prompt;
$('prompt').addEventListener('input', (e) => {
  state.generation.prompt = e.target.value; // r2 (P1 [human specify] / [human modify] in the loop)
  save();
});

// P1 [model generate]~: r1 + r2 -> r3. Each run is a round of the loop; earlier rounds are kept.
$('generate').addEventListener('click', async () => {
  const prompt = state.generation.prompt.trim();
  if (!prompt) return status('Write a prompt first.', true);
  const round = { id: uid('g'), prompt, text: '', status: 'loading' };
  state.generation.rounds.push(round);
  ui.round = state.generation.rounds.length - 1;
  renderGenerate();
  status('Generating…');
  try {
    const { text } = await api('/api/generate', { document: docToPlain(state), prompt });
    round.text = text;
    round.status = 'done';
    status('Generated. Select part of the text (or none for all) and insert it.');
  } catch (err) {
    round.status = 'error';
    round.text = err.message;
    status(err.message, true);
  }
  save();
  renderGenerate();
});

function renderGenerate() {
  const rounds = state.generation.rounds;
  $('generate').textContent = rounds.length ? 'Generate again' : 'Generate';
  $('generate').disabled = rounds.some((r) => r.status === 'loading');
  if (!rounds.length) {
    $('rounds').innerHTML = '<p class="empty">Generated text will appear here.</p>';
    return;
  }
  const r = rounds[Math.max(0, Math.min(ui.round, rounds.length - 1))];
  $('rounds').innerHTML = `
    <div class="round-tabs">${rounds
      .map((x, i) => `<button class="small ${x === r ? 'on' : ''}" data-round="${i}">${i + 1}</button>`)
      .join('')}</div>
    <div class="round-prompt">Prompt: ${esc(r.prompt)}</div>
    ${
      r.status === 'loading'
        ? '<div class="output"><span class="spinner"></span> Generating…</div>'
        : `<div class="output" id="output">${esc(r.text)}</div>`
    }
    <div class="field-actions">
      <button id="insert" ${r.status !== 'done' ? 'disabled' : ''} title="Insert the selected part (or all) at the document cursor">Insert into document</button>
      <button id="reuse-prompt" class="ghost">Edit this prompt</button>
    </div>`;
  $('rounds').querySelectorAll('[data-round]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.round = Number(b.dataset.round);
      renderGenerate();
    }),
  );
  $('reuse-prompt').addEventListener('click', () => {
    $('prompt').value = state.generation.prompt = r.prompt;
    $('prompt').focus();
    save();
  });
  const insert = $('insert');
  insert.addEventListener('mousedown', (e) => e.preventDefault()); // keep the output selection
  insert.addEventListener('click', () => {
    // P2 [human select]: r4 = selected part of r3, or all of it
    const sel = window.getSelection();
    const out = $('output');
    let text = r.text;
    if (sel.rangeCount && !sel.isCollapsed && out.contains(sel.anchorNode) && out.contains(sel.focusNode)) {
      text = sel.toString();
    }
    // P2 [tool compose]: r1_1 + r4 -> r1_2
    const at = ui.caret ?? docToPlain(state).length;
    const needsSpace = at > 0 && !/\s$/.test(docToPlain(state).slice(0, at)) && !/^\s/.test(text);
    insertText(state, at, (needsSpace ? ' ' : '') + text);
    ui.caret = at + text.length + (needsSpace ? 1 : 0);
    save();
    renderEditor();
    status('Inserted into the document.');
  });
}

/* ---------------- P3–P6: variations panel ---------------- */

function renderSide() {
  renderVariations();
  renderModifiers();
}

function renderVariations() {
  const box = $('variations');
  const f = state.fields[ui.fieldId];
  if (!f) {
    const count = Object.keys(state.fields).length;
    box.innerHTML = `<p class="empty">${
      count ? 'Click a highlighted field in the document to see its variations.' : 'No variation fields yet. Select text in the document and click “Create variations from selection”.'
    }</p>`;
    return;
  }
  const busyField = [...ui.busy].some((k) => k.startsWith(f.id));
  box.innerHTML = `
    <p class="hint">Original: “${esc(f.original.length > 120 ? f.original.slice(0, 120) + '…' : f.original)}”</p>
    ${f.variations
      .map((v, i) => {
        const tag = v.source === 'model' ? `<span class="tag model" title="${esc(v.instruction || '')}">AI: ${esc(v.label || shorten(v.instruction))}</span>` : `<span class="tag">${v.source}</span>`;
        return `<div class="var-card ${v.id === ui.selectedVar ? 'selected' : ''} ${i === f.active ? 'active' : ''} ${v.id === ui.fresh ? 'fresh' : ''}" data-var="${v.id}">
          <div class="var-head">
            <strong>#${i + 1}</strong>${tag}<span class="spacer"></span>
            <label class="small"><input type="radio" name="active" data-show="${v.id}" ${i === f.active ? 'checked' : ''}/> In document</label>
            <button class="small ghost" data-del="${v.id}" ${f.variations.length <= 1 ? 'disabled' : ''} title="Delete variation">✕</button>
          </div>
          <textarea rows="${Math.min(8, Math.max(2, Math.ceil(v.text.length / 45)))}" data-edit="${v.id}">${esc(v.text)}</textarea>
        </div>`;
      })
      .join('')}
    ${[...ui.busy].filter((k) => k.startsWith(f.id)).map(() => '<div class="var-card"><span><span class="spinner"></span> Rewriting…</span></div>').join('')}
    <label class="hint" for="instruction">Rewrite the selected variation (#${f.variations.findIndex((v) => v.id === ui.selectedVar) + 1}) with AI:</label>
    <form class="rewrite" id="rewrite-form">
      <input type="text" id="instruction" placeholder="e.g. make it more concise" autocomplete="off" />
      <button class="primary" ${busyField ? 'disabled' : ''}>Rewrite</button>
    </form>
    <div class="field-actions">
      <button class="small" id="dissolve" title="Keep the variation shown in the document as plain text">Keep shown variation &amp; remove field</button>
    </div>`;

  // P5/P6 [human select]: r9 = the clicked variation
  box.querySelectorAll('.var-card[data-var]').forEach((card) =>
    card.addEventListener('mousedown', () => {
      if (ui.selectedVar === card.dataset.var) return;
      ui.selectedVar = card.dataset.var;
      box.querySelectorAll('.var-card').forEach((c) => c.classList.toggle('selected', c === card));
      const lab = box.querySelector('label[for="instruction"]');
      if (lab) lab.textContent = `Rewrite the selected variation (#${f.variations.findIndex((v) => v.id === ui.selectedVar) + 1}) with AI:`;
    }),
  );
  // P4 [human select] r8 + [tool modify] r1_4 -> r1_5
  box.querySelectorAll('[data-show]').forEach((r) =>
    r.addEventListener('change', () => {
      setActive(state, f.id, r.dataset.show);
      save();
      renderEditor();
      renderVariations();
    }),
  );
  // P3 [human modify] on r7: edit a variation
  box.querySelectorAll('[data-edit]').forEach((t) =>
    t.addEventListener('input', () => {
      updateVariation(state, f.id, t.dataset.edit, t.value);
      save();
      const span = editor.querySelector(`[data-field="${f.id}"]`);
      if (span) span.textContent = segmentText(state, { type: 'field', id: f.id });
    }),
  );
  box.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteVariation(state, f.id, b.dataset.del);
      if (ui.selectedVar === b.dataset.del) ui.selectedVar = f.variations[f.active].id;
      save();
      renderEditor();
      renderVariations();
    }),
  );
  $('rewrite-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const instruction = $('instruction').value.trim();
    if (!instruction) return status('Write an instruction first.', true);
    rewrite(instruction, null); // P5
  });
  $('dissolve').addEventListener('click', () => {
    dissolveField(state, f.id);
    ui.fieldId = ui.selectedVar = null;
    save();
    renderEditor();
    renderSide();
  });
}

const shorten = (s = '') => (s.length > 24 ? s.slice(0, 24) + '…' : s);

/**
 * P5: r9 + r10 -> [model modify]~ r11 -> [tool compose] r7_3 -> [model generate]~ r12 -> [tool compose] r13
 * P6: r9 + r13 -> [model modify]~ r11 -> [tool compose] r7_4
 */
async function rewrite(instruction, modifier) {
  const f = state.fields[ui.fieldId];
  const v = f?.variations.find((x) => x.id === ui.selectedVar);
  if (!f || !v) return status('Select a variation first.', true);
  const key = `${f.id}:${uid('b')}`;
  ui.busy.add(key);
  renderVariations();
  status(modifier ? `Applying “${modifier.label}”…` : 'Rewriting…');
  try {
    const { text } = await api('/api/modify', { text: v.text, instruction, document: docToPlain(state) });
    const nv = addVariation(state, f.id, text, { instruction, label: modifier?.label, from: v.id });
    ui.fresh = nv.id;
    save();
    ui.busy.delete(key);
    renderEditor();
    if (ui.fieldId === f.id) renderVariations();
    if (!modifier) {
      status('New variation added. Naming the instruction as a reusable modifier…');
      const known = state.modifiers.find((m) => m.instruction.trim() === instruction);
      const label = known ? known.label : (await api('/api/label', { instruction })).label;
      const m = makeModifier(state, label, instruction);
      nv.label = m.label;
      save();
      renderSide();
      status(`New variation added. Saved modifier “${m.label}”.`);
    } else {
      status(`Applied “${modifier.label}”.`);
    }
  } catch (err) {
    status(err.message, true);
  } finally {
    ui.busy.delete(key);
    if (ui.fieldId === f.id) renderVariations();
  }
}

/* ---------------- r13 modifiers: P6 apply, P7 edit ---------------- */

function renderModifiers() {
  const box = $('modifiers');
  if (!state.modifiers.length) {
    box.innerHTML = '<p class="empty">Instructions you use to rewrite a variation are saved here.</p>';
    return;
  }
  const canApply = state.fields[ui.fieldId] && ui.selectedVar;
  box.innerHTML = `<div class="mod-list">${state.modifiers
    .map((m) =>
      m.id === ui.editingMod
        ? `<form class="mod-edit" data-form="${m.id}">
            <input type="text" name="label" value="${esc(m.label)}" aria-label="Label" />
            <textarea name="instruction" rows="3" aria-label="Instruction">${esc(m.instruction)}</textarea>
            <div class="field-actions"><button class="primary small">Save</button>
            <button type="button" class="small" data-cancel>Cancel</button>
            <button type="button" class="small ghost" data-remove="${m.id}">Delete</button></div>
          </form>`
        : `<div class="mod">
            <button class="apply" data-apply="${m.id}" title="${esc(m.instruction)}" ${canApply ? '' : 'disabled'}>${esc(m.label)}</button>
            <button class="small ghost" data-editmod="${m.id}" title="Edit modifier">✎</button>
          </div>`,
    )
    .join('')}</div>`;
  // P6 [human select] + [model modify]~
  box.querySelectorAll('[data-apply]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = state.modifiers.find((x) => x.id === b.dataset.apply);
      rewrite(m.instruction, m);
    }),
  );
  // P7 [human modify]: r13_1 -> r13_2
  box.querySelectorAll('[data-editmod]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.editingMod = b.dataset.editmod;
      renderModifiers();
    }),
  );
  box.querySelectorAll('[data-form]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      updateModifier(state, form.dataset.form, { label: form.label.value, instruction: form.instruction.value });
      ui.editingMod = null;
      save();
      renderModifiers();
    });
    form.querySelector('[data-cancel]').addEventListener('click', () => {
      ui.editingMod = null;
      renderModifiers();
    });
    form.querySelector('[data-remove]').addEventListener('click', () => {
      deleteModifier(state, form.dataset.form);
      ui.editingMod = null;
      save();
      renderModifiers();
    });
  });
}

$('reset').addEventListener('click', () => {
  if (!confirm('Clear the document, variations, modifiers and generations?')) return;
  state = createState(SAMPLE);
  Object.assign(ui, { fieldId: null, selectedVar: null, docSel: null, caret: null, round: -1, editingMod: null });
  $('prompt').value = '';
  save();
  renderAll();
});

function renderAll() {
  renderEditor();
  renderGenerate();
  renderSide();
}
renderAll();
