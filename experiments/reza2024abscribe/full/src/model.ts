// Typed application state for System X.
// Names follow the design identifiers (document, draft_prompt, draft_candidate,
// variations, modifier, ...) without their version suffix.

export type VariationSource = 'original' | 'manual' | 'ai';

/** One alternative wording of a segment (original_variation / generated_variation are kinds of this). */
export interface Variation {
  id: string;
  text: string;
  source: VariationSource;
  /** for source 'ai': the instruction that produced it */
  instruction?: string;
  /** for source 'manual': the alternative it was cloned from */
  clonedFrom?: string;
  createdAt: number;
}

/** variations: the set of alternative wordings stored for one segment. */
export interface VariationSet {
  id: string;
  variations: Variation[];
  /** chosen_variation: the alternative shown in the document */
  activeId: string;
}

/** An inline @ai draft at a position in the document (process 1). */
export interface Draft {
  id: string;
  /** draft_prompt */
  prompt: string;
  /** draft_candidate, one per round; earlier rounds are kept for comparison */
  candidates: { prompt: string; text: string }[];
  index: number;
  status: 'idle' | 'loading' | 'error';
  error?: string;
}

/** modifier: a saved reusable revision command, shown as a button. */
export interface Modifier {
  id: string;
  label: string;
  instruction: string;
}

export type DocSegment =
  | { kind: 'text'; text: string }
  | { kind: 'var'; setId: string }
  | { kind: 'draft'; draftId: string };

export interface AppState {
  /** document: ordered segments of the text the writer composes */
  doc: DocSegment[];
  sets: Record<string, VariationSet>;
  drafts: Record<string, Draft>;
  modifiers: Modifier[];
}

let counter = 0;
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyState(): AppState {
  return {
    doc: [
      {
        kind: 'text',
        text:
          'Welcome to the editor.\n\nSelect any phrase and click "Create variations" to keep alternatives side by side. ' +
          'Type @ai followed by an instruction and press Enter to draft text with the model.\n\n',
      },
    ],
    sets: {},
    drafts: {},
    modifiers: [],
  };
}

/** Merge adjacent text segments and drop empty ones. */
export function normalize(doc: DocSegment[]): DocSegment[] {
  const out: DocSegment[] = [];
  for (const seg of doc) {
    if (seg.kind === 'text') {
      if (!seg.text) continue;
      const last = out[out.length - 1];
      if (last && last.kind === 'text') {
        last.text += seg.text;
        continue;
      }
      out.push({ kind: 'text', text: seg.text });
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

/** Linear length of a segment: chips (variation sets, drafts) count as 1. */
export function segLength(seg: DocSegment): number {
  return seg.kind === 'text' ? seg.text.length : 1;
}

/** Map a linear position to a segment and an offset inside it. */
export function locate(doc: DocSegment[], pos: number): { index: number; offset: number } | null {
  let acc = 0;
  for (let i = 0; i < doc.length; i++) {
    const len = segLength(doc[i]);
    if (pos <= acc + len && doc[i].kind === 'text') return { index: i, offset: pos - acc };
    if (pos < acc + len) return { index: i, offset: pos - acc };
    acc += len;
  }
  return null;
}

/** Replace [start,end) of a text segment with a new segment. Returns the new segment's index. */
function spliceText(state: AppState, index: number, start: number, end: number, insert: DocSegment): number {
  const seg = state.doc[index];
  if (!seg || seg.kind !== 'text') throw new Error('Range is not inside plain text');
  const before: DocSegment = { kind: 'text', text: seg.text.slice(0, start) };
  const after: DocSegment = { kind: 'text', text: seg.text.slice(end) };
  state.doc.splice(index, 1, before, insert, after);
  const id = insert.kind === 'var' ? insert.setId : insert.kind === 'draft' ? insert.draftId : null;
  state.doc = normalize(state.doc);
  return state.doc.findIndex((s) =>
    (s.kind === 'var' && s.setId === id) || (s.kind === 'draft' && s.draftId === id));
}

/** Find the text-segment range covering linear [start,end); null if it crosses a chip. */
export function textRange(doc: DocSegment[], start: number, end: number) {
  const a = locate(doc, start);
  if (!a || doc[a.index].kind !== 'text') return null;
  const seg = doc[a.index] as { kind: 'text'; text: string };
  const b = a.offset + (end - start);
  if (b > seg.text.length) return null;
  return { index: a.index, start: a.offset, end: b, text: seg.text.slice(a.offset, b) };
}

// ---- Process 1: Draft Text with AI ---------------------------------------

/** [human specify]: an @ai instruction typed at a position becomes a draft widget. */
export function startDraft(state: AppState, index: number, start: number, end: number, prompt: string): Draft {
  const draft: Draft = { id: uid('draft'), prompt, candidates: [], index: 0, status: 'idle' };
  state.drafts[draft.id] = draft;
  spliceText(state, index, start, end, { kind: 'draft', draftId: draft.id });
  return draft;
}

export function addDraftCandidate(draft: Draft, prompt: string, text: string) {
  draft.candidates.push({ prompt, text });
  draft.index = draft.candidates.length - 1;
  draft.status = 'idle';
  draft.error = undefined;
}

// ---- Process 2: Insert AI-Drafted Text -----------------------------------

/** [tool compose]: insert accepted_text at the draft's position (document_1 -> document_2). */
export function acceptDraft(state: AppState, draftId: string): string {
  const draft = state.drafts[draftId];
  const accepted = draft?.candidates[draft.index]?.text;
  if (accepted == null) throw new Error('No suggestion to accept');
  state.doc = normalize(state.doc.map((s) =>
    s.kind === 'draft' && s.draftId === draftId ? { kind: 'text', text: accepted } : s));
  delete state.drafts[draftId];
  return accepted;
}

/** Discard the suggestion without changing the document. */
export function discardDraft(state: AppState, draftId: string) {
  state.doc = normalize(state.doc.filter((s) => !(s.kind === 'draft' && s.draftId === draftId)));
  delete state.drafts[draftId];
}

// ---- Process 3: Create and Manually Edit Variations ----------------------

/** [tool modify]: wrap selected_text as a variation segment whose first alternative is the original wording. */
export function createVariationSet(state: AppState, index: number, start: number, end: number): VariationSet {
  const seg = state.doc[index];
  if (!seg || seg.kind !== 'text') throw new Error('Selection must be inside plain text');
  const text = seg.text.slice(start, end);
  if (!text.trim()) throw new Error('Select some text first');
  const original: Variation = { id: uid('v'), text, source: 'original', createdAt: Date.now() };
  const set: VariationSet = { id: uid('set'), variations: [original], activeId: original.id };
  state.sets[set.id] = set;
  spliceText(state, index, start, end, { kind: 'var', setId: set.id });
  return set;
}

/** [tool expand]: clone an alternative (by default the original) into a new, independently editable copy. */
export function cloneVariation(state: AppState, setId: string, fromId?: string): Variation {
  const set = mustSet(state, setId);
  const from = set.variations.find((v) => v.id === fromId) ?? set.variations[0];
  const copy: Variation = { id: uid('v'), text: from.text, source: 'manual', clonedFrom: from.id, createdAt: Date.now() };
  set.variations.push(copy);
  return copy;
}

/** [human modify]: edit one alternative's text; others are untouched. */
export function editVariation(state: AppState, setId: string, varId: string, text: string) {
  const v = mustSet(state, setId).variations.find((x) => x.id === varId);
  if (!v) throw new Error('Unknown variation');
  v.text = text;
}

// ---- Process 4: Compare and Select Variations ----------------------------

/** [tool modify]: make chosen_variation the active version displayed in the document. */
export function chooseVariation(state: AppState, setId: string, varId: string) {
  const set = mustSet(state, setId);
  if (!set.variations.some((v) => v.id === varId)) throw new Error('Unknown variation');
  set.activeId = varId;
}

export function activeVariation(set: VariationSet): Variation {
  return set.variations.find((v) => v.id === set.activeId) ?? set.variations[0];
}

// ---- Processes 5 and 6: AI command buttons --------------------------------

/** [tool compose]: add generated_variation to the set without replacing existing ones. */
export function addVariation(state: AppState, setId: string, text: string, instruction: string): Variation {
  const set = mustSet(state, setId);
  const v: Variation = { id: uid('v'), text, source: 'ai', instruction, createdAt: Date.now() };
  set.variations.push(v);
  return v;
}

/** [tool compose]: modifier_label + modifier_instruction -> modifier (a reusable button). */
export function addModifier(state: AppState, label: string, instruction: string): Modifier {
  const m: Modifier = { id: uid('mod'), label, instruction };
  state.modifiers.push(m);
  return m;
}

// ---- Process 7: Edit an AI command button --------------------------------

export function updateModifier(state: AppState, id: string, patch: Partial<Pick<Modifier, 'label' | 'instruction'>>) {
  const m = state.modifiers.find((x) => x.id === id);
  if (!m) throw new Error('Unknown command');
  const label = patch.label?.trim();
  const instruction = patch.instruction?.trim();
  if (label !== undefined) {
    if (!label) throw new Error('Label cannot be empty');
    m.label = label;
  }
  if (instruction !== undefined) {
    if (!instruction) throw new Error('Instruction cannot be empty');
    m.instruction = instruction;
  }
}

// ---- helpers ---------------------------------------------------------------

function mustSet(state: AppState, setId: string): VariationSet {
  const set = state.sets[setId];
  if (!set) throw new Error('Unknown variation segment');
  return set;
}

/** Plain text around a chip (variation segment or draft), with active variations resolved. */
export function contextAround(state: AppState, match: (s: DocSegment) => boolean) {
  const parts = state.doc.map((s) => {
    if (s.kind === 'text') return s.text;
    if (s.kind === 'var') return activeVariation(state.sets[s.setId]).text;
    return '';
  });
  const i = state.doc.findIndex(match);
  return {
    before: parts.slice(0, Math.max(i, 0)).join(''),
    after: parts.slice(i + 1).join(''),
  };
}

export function plainText(state: AppState): string {
  return contextAround(state, () => false).after;
}

const KEY = 'system-x-state-v1';
export function save(state: AppState) {
  localStorage.setItem(KEY, JSON.stringify(state));
}
export function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as AppState;
      // drafts in flight are not resumed after reload
      for (const d of Object.values(s.drafts)) if (d.status === 'loading') d.status = 'idle';
      return s;
    }
  } catch {
    /* fall through */
  }
  return emptyState();
}
