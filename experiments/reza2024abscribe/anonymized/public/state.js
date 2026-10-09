// Application state and the deterministic [tool …] operations of the design.
// Pure module (no DOM) so it can be unit-tested with node --test.
//
// r1  document      state.doc       : Segment[]   (text segments and variation-field references)
// r6  original      field.original  : string
// r7  variations*   field.variations: Variation[]
// r13 modifiers     state.modifiers : Modifier[]  ({id, label, instruction})

let counter = 0;
export const uid = (p) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function createState(text = '') {
  return {
    doc: text ? [{ type: 'text', text }] : [],
    fields: {},
    modifiers: [],
    generation: { prompt: '', rounds: [] }, // r2 and the r3 rounds of the P1 loop
  };
}

/** Text a segment shows in the document. */
export function segmentText(state, seg) {
  if (seg.type === 'text') return seg.text;
  const f = state.fields[seg.id];
  return f ? f.variations[f.active]?.text ?? '' : '';
}

/** r1 rendered as plain text (active variations substituted). Used as model context. */
export function docToPlain(state) {
  return state.doc.map((s) => segmentText(state, s)).join('');
}

/** Merge adjacent text segments, drop empty ones, and drop fields no longer referenced. */
export function normalize(state) {
  const out = [];
  for (const seg of state.doc) {
    if (seg.type === 'text') {
      if (!seg.text) continue;
      const prev = out[out.length - 1];
      if (prev && prev.type === 'text') prev.text += seg.text;
      else out.push({ type: 'text', text: seg.text });
    } else if (state.fields[seg.id] && !out.some((s) => s.type === 'field' && s.id === seg.id)) {
      out.push(seg);
    }
  }
  state.doc = out;
  const used = new Set(out.filter((s) => s.type === 'field').map((s) => s.id));
  for (const id of Object.keys(state.fields)) if (!used.has(id)) delete state.fields[id];
  return state;
}

/** Locate a flat offset: returns {index, local} in a text segment, or the boundary after a field. */
function locate(state, offset) {
  let pos = 0;
  for (let i = 0; i < state.doc.length; i++) {
    const seg = state.doc[i];
    const len = segmentText(state, seg).length;
    if (seg.type === 'text' && offset >= pos && offset <= pos + len) return { index: i, local: offset - pos };
    if (seg.type === 'field' && offset > pos && offset < pos + len) return { index: i, inField: true };
    pos += len;
  }
  return { index: state.doc.length, local: 0, end: true };
}

/** P2 [tool compose]: (r1_1) + (r4 selected text) -> (r1_2). Inserts at a caret offset. */
export function insertText(state, offset, text) {
  if (!text) return state;
  const loc = locate(state, Math.max(0, Math.min(offset ?? Infinity, docToPlain(state).length)));
  if (loc.end) state.doc.push({ type: 'text', text });
  else if (loc.inField) state.doc.splice(loc.index + 1, 0, { type: 'text', text });
  else {
    const seg = state.doc[loc.index];
    seg.text = seg.text.slice(0, loc.local) + text + seg.text.slice(loc.local);
  }
  return normalize(state);
}

/**
 * P3 [tool modify]: (r1_2) + (r5 selected span) -> (r1_3) + (r6 original).
 * Replaces the span [start, end) with a variation field. The span must lie in one text segment.
 * Returns {fieldId, original} or throws.
 */
export function makeField(state, start, end) {
  if (end < start) [start, end] = [end, start];
  if (start === end) throw new Error('Select some text in the document first.');
  let pos = 0;
  for (let i = 0; i < state.doc.length; i++) {
    const seg = state.doc[i];
    const len = segmentText(state, seg).length;
    if (seg.type === 'text' && start >= pos && end <= pos + len) {
      const a = start - pos;
      const b = end - pos;
      const original = seg.text.slice(a, b);
      const fieldId = uid('f');
      state.fields[fieldId] = { id: fieldId, original, variations: expandVariations(original), active: 0 };
      state.doc.splice(
        i,
        1,
        { type: 'text', text: seg.text.slice(0, a) },
        { type: 'field', id: fieldId },
        { type: 'text', text: seg.text.slice(b) },
      );
      normalize(state);
      return { fieldId, original };
    }
    pos += len;
  }
  throw new Error('The selection must not overlap an existing variation field.');
}

/** P3 [tool expand]: (r6 original) -> (r7 variations*). The original plus an editable copy. */
export function expandVariations(original) {
  return [
    { id: uid('v'), text: original, source: 'original' },
    { id: uid('v'), text: original, source: 'copy' },
  ];
}

/** P4 [tool modify]: (r1_4) + (r8 chosen variation) -> (r1_5). */
export function setActive(state, fieldId, variationId) {
  const f = state.fields[fieldId];
  const i = f?.variations.findIndex((v) => v.id === variationId) ?? -1;
  if (i < 0) throw new Error('Unknown variation');
  f.active = i;
  return state;
}

/** P3 [human modify] on r7: edit a variation's text. */
export function updateVariation(state, fieldId, variationId, text) {
  const v = state.fields[fieldId]?.variations.find((x) => x.id === variationId);
  if (v) v.text = text;
  return state;
}

export function deleteVariation(state, fieldId, variationId) {
  const f = state.fields[fieldId];
  if (!f || f.variations.length <= 1) return state;
  const activeId = f.variations[f.active].id;
  f.variations = f.variations.filter((v) => v.id !== variationId);
  const i = f.variations.findIndex((v) => v.id === activeId);
  f.active = i >= 0 ? i : 0;
  return state;
}

/** P5/P6 [tool compose]: (r7) + (r11 model output) -> (r7_next). */
export function addVariation(state, fieldId, text, meta = {}) {
  const f = state.fields[fieldId];
  if (!f) throw new Error('The variation field no longer exists.');
  const v = { id: uid('v'), text, source: 'model', ...meta };
  f.variations.push(v);
  return v;
}

/** Turn a field back into plain text, keeping its active variation. */
export function dissolveField(state, fieldId) {
  state.doc = state.doc.map((s) =>
    s.type === 'field' && s.id === fieldId ? { type: 'text', text: segmentText(state, s) } : s,
  );
  return normalize(state);
}

/** P5 [tool compose]: (r10 instruction) + (r12 label) -> (r13 modifier record). */
export function makeModifier(state, label, instruction) {
  const existing = state.modifiers.find((m) => m.instruction.trim() === instruction.trim());
  if (existing) return existing;
  const m = { id: uid('m'), label, instruction };
  state.modifiers.push(m);
  return m;
}

/** P7 [human modify]: (r13_1) -> (r13_2). */
export function updateModifier(state, id, patch) {
  const m = state.modifiers.find((x) => x.id === id);
  if (!m) return null;
  if (typeof patch.label === 'string' && patch.label.trim()) m.label = patch.label.trim();
  if (typeof patch.instruction === 'string' && patch.instruction.trim()) m.instruction = patch.instruction.trim();
  return m;
}

export function deleteModifier(state, id) {
  state.modifiers = state.modifiers.filter((m) => m.id !== id);
  return state;
}
