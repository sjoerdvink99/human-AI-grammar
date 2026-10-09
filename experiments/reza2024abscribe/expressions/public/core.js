// Pure application state and the deterministic [tool …] operations of the design.
// Shared by the browser (app.js) and the node:test tests.
//
// document  : Segment[]  where Segment = {type:'text', text} | {type:'field', id}
// fields    : { [fieldId]: { variations: Variation[], active: number } }   (variations*)
// Variation : { id, text, source: 'original'|'human'|'ai', modifierId?, instruction? }
// modifiers : Modifier[] where Modifier = { id, label, instruction }       (modifier: instruction record)
//
// Linear offsets: every text character counts 1 and every field counts 1.

let counter = 0;
export const uid = (p) => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function emptyState() {
  return {
    document: [{ type: 'text', text: '' }],
    fields: {},
    modifiers: [],
    draftPrompt: '',
    draftRounds: [], // [{prompt, text}] — every round of the P1 loop is kept
    draftIndex: -1,
  };
}

export function normalize(segments) {
  const out = [];
  for (const s of segments) {
    if (s.type === 'text') {
      if (!s.text) continue;
      const prev = out[out.length - 1];
      if (prev && prev.type === 'text') prev.text += s.text;
      else out.push({ type: 'text', text: s.text });
    } else out.push({ type: 'field', id: s.id });
  }
  if (!out.length) out.push({ type: 'text', text: '' });
  return out;
}

export const segLength = (s) => (s.type === 'text' ? s.text.length : 1);
export const docLength = (doc) => doc.reduce((n, s) => n + segLength(s), 0);

/** Split the document at a linear offset; returns [before, after]. */
export function splitAt(doc, pos) {
  const before = [], after = [];
  let at = 0;
  for (const s of doc) {
    const len = segLength(s);
    if (at + len <= pos) before.push(s);
    else if (at >= pos) after.push(s);
    else if (s.type === 'text') {
      before.push({ type: 'text', text: s.text.slice(0, pos - at) });
      after.push({ type: 'text', text: s.text.slice(pos - at) });
    }
    at += len;
  }
  return [before, after];
}

/** Text between two linear offsets; throws if the span contains a field. */
export function plainSlice(doc, start, end) {
  const [, rest] = splitAt(doc, start);
  const [mid] = splitAt(rest, end - start);
  if (mid.some((s) => s.type === 'field')) throw new Error('The selection overlaps an existing variation field.');
  return mid.map((s) => s.text).join('');
}

export function activeText(state, fieldId) {
  const f = state.fields[fieldId];
  return f ? f.variations[f.active]?.text ?? '' : '';
}

/** Document as prose for model prompts. Optional cursor marker and field marker. */
export function documentToText(state, { cursor = -1, markField = null } = {}) {
  let out = '', at = 0;
  for (const s of state.document) {
    if (s.type === 'text') {
      if (cursor >= at && cursor <= at + s.text.length) {
        out += s.text.slice(0, cursor - at) + '<<CURSOR>>' + s.text.slice(cursor - at);
        cursor = -1;
      } else out += s.text;
    } else {
      if (cursor === at) { out += '<<CURSOR>>'; cursor = -1; }
      out += s.id === markField ? '[[FIELD]]' : activeText(state, s.id);
    }
    at += segLength(s);
  }
  if (cursor >= 0) out += '<<CURSOR>>';
  return out;
}

// ---- P2 [tool compose]: document_1 + accepted_text_1 -> document_2
export function insertText(state, pos, text) {
  const [a, b] = splitAt(state.document, Math.max(0, Math.min(pos, docLength(state.document))));
  state.document = normalize([...a, { type: 'text', text }, ...b]);
  return pos + text.length;
}

// ---- P3 [tool modify]: document_2 + selected_text_1 -> document_3 + original_variation_1
export function createField(state, start, end) {
  if (end < start) [start, end] = [end, start];
  const original = plainSlice(state.document, start, end);
  if (!original.trim()) throw new Error('Select some text first.');
  const id = uid('field');
  const [a, rest] = splitAt(state.document, start);
  const [, b] = splitAt(rest, end - start);
  state.document = normalize([...a, { type: 'field', id }, ...b]);
  state.fields[id] = { variations: [], active: 0 };
  const originalVariation = { id: uid('var'), text: original, source: 'original' };
  return { fieldId: id, originalVariation };
}

// ---- P3 [tool expand]: original_variation_1 -> variations_1*
// Seeds the collection with the original and an editable copy for the human to rewrite.
export function expandVariations(state, fieldId, originalVariation) {
  state.fields[fieldId].variations = [
    originalVariation,
    { id: uid('var'), text: originalVariation.text, source: 'human' },
  ];
  state.fields[fieldId].active = 0;
}

// ---- P3 [human modify] helpers: variations_1 -> variations_2
export function updateVariation(state, fieldId, varId, text) {
  const v = state.fields[fieldId]?.variations.find((x) => x.id === varId);
  if (v) v.text = text;
}

export function removeVariation(state, fieldId, varId) {
  const f = state.fields[fieldId];
  if (!f || f.variations.length <= 1) return;
  const i = f.variations.findIndex((x) => x.id === varId);
  if (i < 0) return;
  f.variations.splice(i, 1);
  if (f.active >= i && f.active > 0) f.active--;
}

// ---- P4 [tool modify]: document_4 + chosen_variation_1 -> document_5
export function chooseVariation(state, fieldId, index) {
  const f = state.fields[fieldId];
  if (f && index >= 0 && index < f.variations.length) f.active = index;
}

// ---- P5/P6 [tool compose]: variations + generated_variation -> variations'
export function addVariation(state, fieldId, text, source = 'human', extra = {}) {
  const v = { id: uid('var'), text, source, ...extra };
  state.fields[fieldId].variations.push(v);
  return v;
}

// ---- P5 [tool compose]: modifier_instruction_1 + modifier_label_1 -> modifier_1
export function createModifier(state, instruction, label) {
  const existing = state.modifiers.find((m) => m.instruction.trim().toLowerCase() === instruction.trim().toLowerCase());
  if (existing) return existing;
  const m = { id: uid('mod'), label, instruction: instruction.trim() };
  state.modifiers.push(m);
  return m;
}

// ---- P7 [human modify]: modifier_1 -> modifier_2
export function updateModifier(state, id, patch) {
  const m = state.modifiers.find((x) => x.id === id);
  if (m) Object.assign(m, patch);
}

export function deleteModifier(state, id) {
  state.modifiers = state.modifiers.filter((m) => m.id !== id);
}

/** Drop field records whose segment was deleted from the document. */
export function pruneFields(state) {
  const live = new Set(state.document.filter((s) => s.type === 'field').map((s) => s.id));
  for (const id of Object.keys(state.fields)) if (!live.has(id)) delete state.fields[id];
}

export function fallbackLabel(instruction) {
  return instruction.trim().split(/\s+/).slice(0, 3).join(' ').replace(/[^\w\s-]/g, '') || 'Modifier';
}
