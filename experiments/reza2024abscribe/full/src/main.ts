import './style.css';
import * as api from './api';
import { Editor, esc } from './editor';
import {
  activeVariation, addDraftCandidate, addModifier, addVariation, acceptDraft, chooseVariation, cloneVariation,
  contextAround, createVariationSet, discardDraft, editVariation, load, normalize, save, startDraft, textRange,
  updateModifier, type Modifier, type Variation, type VariationSet,
} from './model';

let state = load();

/** UI-only state (not persisted). */
const ui = {
  focusSetId: null as string | null,
  /** target_text: the alternative AI commands apply to (defaults to the active one) */
  targetVarId: null as string | null,
  pending: [] as { id: string; setId: string; label: string }[],
  editingModifierId: null as string | null,
  selection: null as { start: number; end: number; rect: DOMRect } | null,
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const editorEl = $('#editor');
const sidebar = $('#sidebar');
const toolbar = $('#toolbar');
const selBtn = $<HTMLButtonElement>('#create-variations');
const toastEl = $('#toast');

let saveTimer: number | undefined;
const persist = (now = false) => {
  clearTimeout(saveTimer);
  if (now) save(state);
  else saveTimer = window.setTimeout(() => save(state), 300);
};

function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 4000);
}

const editor = new Editor(editorEl, () => state, {
  onChange(doc) {
    state.doc = normalize(doc);
    if (ui.focusSetId && !state.doc.some((s) => s.kind === 'var' && s.setId === ui.focusSetId)) focusSet(null);
    hideToolbar();
    persist();
  },

  // ---- Process 1: [human specify] -> [model generate]~
  onAiTrigger(index, start, end, prompt) {
    const draft = startDraft(state, index, start, end, prompt);
    editor.render();
    persist(true);
    void generateDraft(draft.id);
  },

  onDraftPrompt(id, prompt) {
    const d = state.drafts[id];
    if (d) d.prompt = prompt;
    persist();
  },

  onDraftAction(id, action) {
    const d = state.drafts[id];
    if (!d) return;
    if (action === 'regenerate') void generateDraft(id); // [human modify] loop back to draft_prompt
    else if (action === 'prev' || action === 'next') {
      d.index = Math.max(0, Math.min(d.candidates.length - 1, d.index + (action === 'next' ? 1 : -1)));
      editor.updateDraft(id);
    } else if (action === 'accept') {
      // ---- Process 2: [human select] -> [tool compose]
      const pos = linearPosOfDraft(id);
      const text = acceptDraft(state, id);
      editor.render();
      editor.root.focus();
      editor.setCaret(pos + text.length);
    } else if (action === 'discard') {
      const pos = linearPosOfDraft(id);
      discardDraft(state, id);
      editor.render();
      editor.root.focus();
      editor.setCaret(pos);
    }
    persist(true);
  },

  onSelection(range) {
    ui.selection = range;
    const ok = range && textRange(state.doc, range.start, range.end)?.text.trim();
    if (!range || !ok) return void (selBtn.hidden = true);
    selBtn.hidden = false;
    placeNear(selBtn, range.rect, 'above');
  },

  onChipClick(setId, chip) {
    focusSet(setId);
    showToolbar(setId, chip);
  },
});

function linearPosOfDraft(id: string) {
  let pos = 0;
  for (const s of state.doc) {
    if (s.kind === 'draft' && s.draftId === id) return pos;
    pos += s.kind === 'text' ? s.text.length : 1;
  }
  return pos;
}

/** Process 1 [model generate]~: document + draft_prompt -> draft_candidate */
async function generateDraft(id: string) {
  const d = state.drafts[id];
  if (!d || d.status === 'loading') return;
  const prompt = d.prompt.trim();
  if (!prompt) return toast('Write an instruction for the draft first');
  d.status = 'loading';
  editor.updateDraft(id);
  const ctx = contextAround(state, (s) => s.kind === 'draft' && s.draftId === id);
  try {
    const text = await api.draftText({ prompt, ...ctx });
    const cur = state.drafts[id];
    if (!cur) return; // discarded meanwhile
    addDraftCandidate(cur, prompt, text);
  } catch (e) {
    const cur = state.drafts[id];
    if (!cur) return;
    cur.status = 'error';
    cur.error = (e as Error).message;
  }
  editor.updateDraft(id);
  persist(true);
}

// ---- Process 3: [human select] -> [tool modify] ---------------------------
selBtn.addEventListener('mousedown', (e) => e.preventDefault());
selBtn.addEventListener('click', () => {
  const r = ui.selection && textRange(state.doc, ui.selection.start, ui.selection.end);
  if (!r) return toast('Select text that does not overlap an existing variation segment');
  try {
    const set = createVariationSet(state, r.index, r.start, r.end);
    editor.render();
    selBtn.hidden = true;
    document.getSelection()?.removeAllRanges();
    focusSet(set.id);
    const chip = editor.chipEl(set.id);
    if (chip) showToolbar(set.id, chip);
    persist(true);
  } catch (e) {
    toast((e as Error).message);
  }
});

function focusSet(setId: string | null) {
  ui.focusSetId = setId;
  ui.targetVarId = null;
  ui.editingModifierId = null;
  editor.setChipFocus(setId);
  renderSidebar();
}

function targetOf(set: VariationSet): Variation {
  return set.variations.find((v) => v.id === ui.targetVarId) ?? activeVariation(set);
}

const sourceName = (v: Variation, i: number) =>
  v.source === 'original' ? 'Original' : v.source === 'ai' ? `AI · ${i + 1}` : `Copy · ${i + 1}`;

// ---- Process 4: pop-up toolbar with in-place hover preview -------------------
function showToolbar(setId: string, chip: HTMLElement) {
  const set = state.sets[setId];
  if (!set) return;
  const pending = ui.pending.filter((p) => p.setId === setId);
  toolbar.innerHTML =
    `<div class="tb-row">` +
    set.variations.map((v, i) =>
      `<button class="pill ${v.id === set.activeId ? 'active' : ''}" data-choose="${v.id}" title="${esc(v.text)}">` +
      `${esc(sourceName(v, i))}</button>`).join('') +
    pending.map(() => `<span class="pill loading"><span class="spinner"></span></span>`).join('') +
    `<button class="tb-clone" data-clone title="Clone the original wording into a new alternative">＋ Clone</button>` +
    `</div>` +
    (state.modifiers.length
      ? `<div class="tb-row cmds">` + state.modifiers.map((m) =>
          `<button class="cmd" data-mod="${m.id}" title="${esc(m.instruction)}">✦ ${esc(m.label)}</button>`).join('') + `</div>`
      : '') +
    `<div class="tb-row"><button class="link" data-custom>✦ New AI command…</button></div>`;
  toolbar.hidden = false;
  placeNear(toolbar, chip.getBoundingClientRect(), 'below');
  toolbar.dataset.set = setId;
}

function hideToolbar() {
  if (toolbar.dataset.set) editor.updateChip(toolbar.dataset.set);
  toolbar.hidden = true;
  delete toolbar.dataset.set;
}

toolbar.addEventListener('mouseover', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-choose]')?.dataset.choose;
  const setId = toolbar.dataset.set;
  if (!id || !setId) return;
  const v = state.sets[setId]?.variations.find((x) => x.id === id);
  if (v) editor.updateChip(setId, v.text); // preview in context
});
toolbar.addEventListener('mouseout', (e) => {
  const setId = toolbar.dataset.set;
  if (setId && (e.target as HTMLElement).closest('[data-choose]')) editor.updateChip(setId);
});
toolbar.addEventListener('mousedown', (e) => e.preventDefault());
toolbar.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const setId = toolbar.dataset.set;
  if (!setId) return;
  const choose = el.closest<HTMLElement>('[data-choose]')?.dataset.choose;
  const mod = el.closest<HTMLElement>('[data-mod]')?.dataset.mod;
  if (choose) choose_(setId, choose);
  else if (el.closest('[data-clone]')) clone_(setId);
  else if (mod) {
    // Process 6 from the toolbar: target is the alternative shown in the document
    ui.targetVarId = state.sets[setId].activeId;
    void applyModifier(setId, mod);
  } else if (el.closest('[data-custom]')) {
    hideToolbar();
    sidebar.querySelector<HTMLTextAreaElement>('#instruction')?.focus();
    return;
  }
  const chip = editor.chipEl(setId);
  if (chip && !toolbar.hidden) showToolbar(setId, chip);
});

document.addEventListener('mousedown', (e) => {
  const t = e.target as HTMLElement;
  if (!toolbar.hidden && !toolbar.contains(t) && !t.closest('.var-chip')) hideToolbar();
});
window.addEventListener('resize', hideToolbar);
editorEl.parentElement!.addEventListener('scroll', hideToolbar);

function choose_(setId: string, varId: string) {
  chooseVariation(state, setId, varId); // Process 4 [tool modify]
  editor.updateChip(setId);
  renderSidebar();
  persist(true);
}

function clone_(setId: string, fromId?: string) {
  const v = cloneVariation(state, setId, fromId); // Process 3 [tool expand]
  editor.updateChip(setId);
  ui.targetVarId = v.id;
  renderSidebar();
  sidebar.querySelector<HTMLTextAreaElement>(`textarea[data-edit="${v.id}"]`)?.focus();
  persist(true);
}

// ---- Processes 5 and 6 ---------------------------------------------------------

async function runModify(setId: string, instruction: string, pendingLabel: string): Promise<boolean> {
  const set = state.sets[setId];
  const target = targetOf(set);
  if (!target.text.trim()) {
    toast('The target alternative is empty');
    return false;
  }
  const job = { id: Math.random().toString(36).slice(2), setId, label: pendingLabel };
  ui.pending.push(job);
  editor.setChipBusy(setId, true);
  renderSidebar();
  try {
    const ctx = contextAround(state, (s) => s.kind === 'var' && s.setId === setId);
    const text = await api.modifyText({ text: target.text, instruction, ...ctx }); // [model modify]~
    if (!state.sets[setId]) return false;
    addVariation(state, setId, text, instruction); // [tool compose] -> variations_n+1
    persist(true);
    return true;
  } catch (e) {
    toast(`AI revision failed: ${(e as Error).message}`);
    return false;
  } finally {
    ui.pending = ui.pending.filter((p) => p !== job);
    editor.setChipBusy(setId, ui.pending.some((p) => p.setId === setId));
    editor.updateChip(setId);
    renderSidebar();
    refreshToolbar();
  }
}

/** Process 5: modifier_instruction -> generated_variation, then -> modifier_label -> modifier. */
async function createCommand(setId: string, instruction: string) {
  const ok = await runModify(setId, instruction, instruction);
  if (!ok) return;
  let label: string;
  try {
    label = await api.labelInstruction(instruction); // [model generate]~
  } catch (e) {
    label = instruction.split(/\s+/).slice(0, 3).join(' ');
    toast(`Could not generate a label (${(e as Error).message}); using a placeholder you can edit.`);
  }
  addModifier(state, label, instruction); // [tool compose]
  persist(true);
  renderSidebar();
  refreshToolbar();
}

/** Process 6: saved modifier applied to target_text. */
async function applyModifier(setId: string, modId: string) {
  const m = state.modifiers.find((x) => x.id === modId);
  if (m) await runModify(setId, m.instruction, m.label);
}

function refreshToolbar() {
  const setId = toolbar.dataset.set;
  const chip = setId && editor.chipEl(setId);
  if (setId && chip && !toolbar.hidden) showToolbar(setId, chip);
}

// ---- Sidebar ---------------------------------------------------------------------

function renderSidebar() {
  const set = ui.focusSetId ? state.sets[ui.focusSetId] : null;
  const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.edit;
  let html = '';
  if (!set) {
    html += `<section><h2>Variations</h2><p class="hint">Select a phrase in the document and click
      <b>Create variations</b>, or click a highlighted segment to see its alternatives.</p></section>`;
  } else {
    const target = targetOf(set);
    const pending = ui.pending.filter((p) => p.setId === set.id);
    html += `<section><h2>Variations <span class="count">${set.variations.length}</span></h2>
      <p class="hint">Hover to preview in the document. Click a card to make it the target for AI commands.</p>
      <div class="cards">` +
      set.variations.map((v, i) => `
        <div class="card ${v.id === set.activeId ? 'active' : ''} ${v.id === target.id ? 'target' : ''}" data-card="${v.id}">
          <div class="card-head">
            <span class="badge ${v.source}">${esc(sourceName(v, i))}</span>
            ${v.id === target.id ? '<span class="tag">target</span>' : ''}
            <span class="grow"></span>
            ${v.id === set.activeId
              ? '<span class="showing">● shown</span>'
              : `<button class="small" data-show="${v.id}">Show in document</button>`}
            <button class="small ghost" data-clone-from="${v.id}" title="Clone this alternative">Clone</button>
          </div>
          <textarea data-edit="${v.id}" rows="${Math.min(8, Math.max(2, Math.ceil(v.text.length / 38)))}">${esc(v.text)}</textarea>
          ${v.instruction ? `<div class="from">✦ ${esc(v.instruction)}</div>` : ''}
        </div>`).join('') +
      pending.map((p) => `<div class="card loading"><span class="spinner"></span> Generating “${esc(p.label)}”…</div>`).join('') +
      `</div>
      <button class="wide" data-clone-from="${set.variations[0].id}">＋ Clone original</button>
      </section>
      <section><h2>Revise with AI</h2>
        <p class="hint">Applies to <b>${esc(sourceName(target, set.variations.indexOf(target)))}</b>. The result is added as a new alternative and the instruction is saved as a reusable command.</p>
        <textarea id="instruction" rows="3" placeholder="e.g. Make it more vivid and concrete"></textarea>
        <button class="primary wide" id="make-command">✦ Generate &amp; save as command</button>
      </section>`;
  }
  html += `<section><h2>AI commands</h2>` +
    (state.modifiers.length
      ? `<div class="mods">` + state.modifiers.map((m) => modifierHtml(m, !!set)).join('') + `</div>`
      : `<p class="hint">No commands yet. Commands are created from instructions you write under “Revise with AI”.</p>`) +
    `</section>`;
  const instr = sidebar.querySelector<HTMLTextAreaElement>('#instruction')?.value ?? '';
  sidebar.innerHTML = html;
  const instrEl = sidebar.querySelector<HTMLTextAreaElement>('#instruction');
  if (instrEl) instrEl.value = instr;
  if (focusedId) {
    const ta = sidebar.querySelector<HTMLTextAreaElement>(`textarea[data-edit="${focusedId}"]`);
    ta?.focus();
    ta?.setSelectionRange(ta.value.length, ta.value.length);
  }
}

function modifierHtml(m: Modifier, canApply: boolean) {
  if (ui.editingModifierId === m.id) {
    return `<form class="mod-edit" data-mod-form="${m.id}">
      <label>Label<input name="label" value="${esc(m.label)}" maxlength="40" required /></label>
      <label>Instruction<textarea name="instruction" rows="3" required>${esc(m.instruction)}</textarea></label>
      <div class="row"><span class="grow"></span><button type="button" class="ghost" data-mod-cancel>Cancel</button>
      <button class="primary" type="submit">Save</button></div></form>`;
  }
  return `<div class="mod"><button class="cmd" data-apply="${m.id}" ${canApply ? '' : 'disabled'} title="${esc(m.instruction)}">✦ ${esc(m.label)}</button>
    <button class="icon" data-edit-mod="${m.id}" title="Edit command">✎</button></div>`;
}

sidebar.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const setId = ui.focusSetId;
  const d = (k: string) => el.closest<HTMLElement>(`[data-${k}]`)?.getAttribute(`data-${k}`);
  if (d('edit-mod')) {
    ui.editingModifierId = d('edit-mod')!;
    return renderSidebar();
  }
  if (el.closest('[data-mod-cancel]')) {
    ui.editingModifierId = null;
    return renderSidebar();
  }
  if (!setId) return;
  if (d('show')) return choose_(setId, d('show')!);
  if (d('clone-from')) return clone_(setId, d('clone-from')!);
  if (d('apply')) return void applyModifier(setId, d('apply')!);
  if (el.id === 'make-command') {
    const ta = sidebar.querySelector<HTMLTextAreaElement>('#instruction')!;
    const instruction = ta.value.trim();
    if (!instruction) return toast('Describe how the text should change');
    ta.value = '';
    return void createCommand(setId, instruction);
  }
  const card = d('card');
  if (card && card !== ui.targetVarId) {
    ui.targetVarId = card; // Process 5/6 [human select] target_text
    renderSidebar();
  }
});

sidebar.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const id = form.dataset.modForm!;
  const fd = new FormData(form);
  try {
    // Process 7 [human modify]: modifier_1 -> modifier_2
    updateModifier(state, id, { label: String(fd.get('label')), instruction: String(fd.get('instruction')) });
    ui.editingModifierId = null;
    persist(true);
    renderSidebar();
    refreshToolbar();
  } catch (err) {
    toast((err as Error).message);
  }
});

// Process 3 [human modify]: edit each alternative independently
sidebar.addEventListener('input', (e) => {
  const ta = e.target as HTMLTextAreaElement;
  const id = ta.dataset.edit;
  if (!id || !ui.focusSetId) return;
  editVariation(state, ui.focusSetId, id, ta.value);
  editor.updateChip(ui.focusSetId);
  persist();
});
sidebar.addEventListener('focusin', (e) => {
  const id = (e.target as HTMLElement).dataset?.edit;
  if (id && id !== ui.targetVarId) {
    ui.targetVarId = id;
    sidebar.querySelectorAll('.card').forEach((c) => {
      const isT = (c as HTMLElement).dataset.card === id;
      c.classList.toggle('target', isT);
    });
  }
});
// hover a card -> preview it in the document
sidebar.addEventListener('mouseover', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-card]')?.dataset.card;
  const set = ui.focusSetId && state.sets[ui.focusSetId];
  if (!id || !set) return;
  const v = set.variations.find((x) => x.id === id);
  if (v && v.id !== set.activeId) editor.updateChip(set.id, v.text);
});
sidebar.addEventListener('mouseout', (e) => {
  if (ui.focusSetId && (e.target as HTMLElement).closest('[data-card]')) editor.updateChip(ui.focusSetId);
});

function placeNear(el: HTMLElement, rect: DOMRect, where: 'above' | 'below') {
  const w = el.offsetWidth;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2));
  const top = where === 'above' ? rect.top - el.offsetHeight - 8 : rect.bottom + 8;
  el.style.left = `${left + window.scrollX}px`;
  el.style.top = `${Math.max(8, top) + window.scrollY}px`;
}

editor.render();
renderSidebar();
// drafts restored from storage without a suggestion get one now
for (const d of Object.values(state.drafts)) if (!d.candidates.length) void generateDraft(d.id);
