// The rich-text editing surface (the "tool" of the design).
// The DOM is rendered from AppState.doc and serialized back into it on input.
// Variation segments and @ai drafts are non-editable inline chips.
import { activeVariation, type AppState, type DocSegment, type Draft } from './model';

type Token =
  | { type: 'text'; node: Text; text: string }
  | { type: 'nl'; node: Node }
  | { type: 'chip'; node: HTMLElement; seg: DocSegment };

export function tokenize(root: HTMLElement): Token[] {
  const out: Token[] = [];
  const endsWithNl = () => {
    const last = out[out.length - 1];
    return !last || last.type === 'nl' || (last.type === 'text' && last.text.endsWith('\n'));
  };
  const visit = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text;
      if (t.data) out.push({ type: 'text', node: t, text: t.data });
      return;
    }
    if (!(n instanceof HTMLElement)) return;
    if (n.dataset.set) return void out.push({ type: 'chip', node: n, seg: { kind: 'var', setId: n.dataset.set } });
    if (n.dataset.draft) return void out.push({ type: 'chip', node: n, seg: { kind: 'draft', draftId: n.dataset.draft } });
    if (n.tagName === 'BR') {
      if (n !== root.lastChild) out.push({ type: 'nl', node: n });
      return;
    }
    // block elements a browser may insert on paste/enter
    if ((n.tagName === 'DIV' || n.tagName === 'P') && !endsWithNl()) out.push({ type: 'nl', node: n });
    n.childNodes.forEach(visit);
  };
  root.childNodes.forEach(visit);
  return out;
}

const tokenLen = (t: Token) => (t.type === 'text' ? t.text.length : 1);

export function serialize(root: HTMLElement): DocSegment[] {
  const doc: DocSegment[] = [];
  for (const t of tokenize(root)) {
    const s = t.type === 'chip' ? t.seg : { kind: 'text' as const, text: t.type === 'text' ? t.text : '\n' };
    const last = doc[doc.length - 1];
    if (s.kind === 'text' && last?.kind === 'text') last.text += s.text;
    else doc.push(s);
  }
  return doc;
}

/** DOM boundary point -> linear position (chips count as one). */
export function pointToLinear(tokens: Token[], container: Node, offset: number): number {
  const r = document.createRange();
  r.setStart(container, offset);
  let pos = 0;
  for (const t of tokens) {
    if (t.type === 'text' && t.node === container) return pos + offset;
    if (r.comparePoint(t.node, 0) >= 0) return pos;
    pos += tokenLen(t);
  }
  return pos;
}

export interface EditorHandlers {
  onChange(doc: DocSegment[]): void;
  /** Enter pressed on a line containing "@ai <prompt>": [human specify] in process 1 */
  onAiTrigger(index: number, start: number, end: number, prompt: string): void;
  onSelection(range: { start: number; end: number; rect: DOMRect } | null): void;
  onChipClick(setId: string, chip: HTMLElement): void;
  onDraftAction(draftId: string, action: string): void;
  onDraftPrompt(draftId: string, prompt: string): void;
}

export class Editor {
  constructor(public root: HTMLElement, private state: () => AppState, private h: EditorHandlers) {
    root.contentEditable = 'plaintext-only';
    if (root.contentEditable !== 'plaintext-only') root.contentEditable = 'true';
    root.spellcheck = true;

    root.addEventListener('input', (e) => {
      if (e.target !== root) return;
      this.h.onChange(serialize(root));
    });
    root.addEventListener('keydown', (e) => this.onKeyDown(e));
    root.addEventListener('paste', (e) => {
      if (e.target !== root && !(e.target instanceof Text)) return;
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') ?? '';
      document.execCommand('insertText', false, text);
    });
    root.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const draft = el.closest<HTMLElement>('[data-draft]');
      const action = el.closest<HTMLElement>('[data-action]')?.dataset.action;
      if (draft && action) {
        e.preventDefault();
        this.h.onDraftAction(draft.dataset.draft!, action);
        return;
      }
      const chip = el.closest<HTMLElement>('[data-set]');
      if (chip) this.h.onChipClick(chip.dataset.set!, chip);
    });
    root.addEventListener('input', (e) => {
      const el = e.target as HTMLElement;
      if (el.classList?.contains('draft-prompt')) {
        this.h.onDraftPrompt(el.closest<HTMLElement>('[data-draft]')!.dataset.draft!, (el as HTMLInputElement).value);
      }
    }, true);
    document.addEventListener('selectionchange', () => this.reportSelection());
  }

  private onKeyDown(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    if (el.classList.contains('draft-prompt')) {
      const id = el.closest<HTMLElement>('[data-draft]')!.dataset.draft!;
      if (e.key === 'Enter') {
        e.preventDefault();
        this.h.onDraftAction(id, 'regenerate');
      } else if (e.key === 'Escape') {
        this.h.onDraftAction(id, 'discard');
      }
      e.stopPropagation();
      return;
    }
    if (e.target !== this.root || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const sel = this.linearSelection();
    if (sel && sel.start === sel.end && this.tryAiTrigger(sel.start)) return;
    document.execCommand('insertText', false, '\n');
  }

  /** Detect "@ai <instruction>" between the line start and the caret. */
  private tryAiTrigger(pos: number): boolean {
    const doc = serialize(this.root);
    let acc = 0;
    for (let i = 0; i < doc.length; i++) {
      const seg = doc[i];
      const len = seg.kind === 'text' ? seg.text.length : 1;
      if (seg.kind === 'text' && pos >= acc && pos <= acc + len) {
        const offset = pos - acc;
        const lineStart = seg.text.lastIndexOf('\n', offset - 1) + 1;
        const line = seg.text.slice(lineStart, offset);
        const m = line.match(/(^|\s)@ai\s+(\S.*)$/i);
        if (!m) return false;
        const at = lineStart + (m.index ?? 0) + m[1].length;
        this.h.onChange(doc);
        this.h.onAiTrigger(i, at, offset, m[2].trim());
        return true;
      }
      acc += len;
    }
    return false;
  }

  linearSelection(): { start: number; end: number } | null {
    const sel = document.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const r = sel.getRangeAt(0);
    if (!this.root.contains(r.startContainer) || !this.root.contains(r.endContainer)) return null;
    const tokens = tokenize(this.root);
    return {
      start: pointToLinear(tokens, r.startContainer, r.startOffset),
      end: pointToLinear(tokens, r.endContainer, r.endOffset),
    };
  }

  private reportSelection() {
    const sel = document.getSelection();
    const lin = this.linearSelection();
    if (!sel || !lin || lin.start === lin.end) return this.h.onSelection(null);
    this.h.onSelection({ ...lin, rect: sel.getRangeAt(0).getBoundingClientRect() });
  }

  setCaret(pos: number) {
    let acc = 0;
    const r = document.createRange();
    for (const t of tokenize(this.root)) {
      const len = tokenLen(t);
      if (t.type === 'text' && pos <= acc + len) {
        r.setStart(t.node, pos - acc);
        break;
      }
      if (pos <= acc) {
        r.setStartBefore(t.node);
        break;
      }
      acc += len;
      r.setStartAfter(t.node);
    }
    if (!r.startContainer || r.startContainer === document) r.setStart(this.root, this.root.childNodes.length);
    r.collapse(true);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
  }

  /** Full render from state (structural changes only). */
  render() {
    const s = this.state();
    this.root.replaceChildren();
    for (const seg of s.doc) {
      if (seg.kind === 'text') this.root.append(document.createTextNode(seg.text));
      else if (seg.kind === 'var') this.root.append(this.chip(seg.setId));
      else this.root.append(this.draftChip(seg.draftId));
    }
  }

  private chip(setId: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'var-chip';
    el.contentEditable = 'false';
    el.dataset.set = setId;
    this.fillChip(el, setId);
    return el;
  }

  private fillChip(el: HTMLElement, setId: string, previewText?: string) {
    const set = this.state().sets[setId];
    if (!set) return;
    el.textContent = previewText ?? activeVariation(set).text;
    el.classList.toggle('preview', previewText !== undefined);
    el.dataset.count = String(set.variations.length);
    el.title = `${set.variations.length} alternatives — click to compare`;
  }

  chipEl(setId: string) {
    return this.root.querySelector<HTMLElement>(`[data-set="${setId}"]`);
  }

  /** Update one variation chip in place (also used for hover previews). */
  updateChip(setId: string, previewText?: string) {
    const el = this.chipEl(setId);
    if (el) this.fillChip(el, setId, previewText);
  }

  setChipBusy(setId: string, busy: boolean) {
    this.chipEl(setId)?.classList.toggle('busy', busy);
  }

  setChipFocus(setId: string | null) {
    this.root.querySelectorAll('.var-chip.focused').forEach((e) => e.classList.remove('focused'));
    if (setId) this.chipEl(setId)?.classList.add('focused');
  }

  private draftChip(draftId: string): HTMLElement {
    const el = document.createElement('span');
    el.className = 'draft-chip';
    el.contentEditable = 'false';
    el.dataset.draft = draftId;
    this.fillDraft(el, this.state().drafts[draftId]);
    return el;
  }

  updateDraft(draftId: string) {
    const el = this.root.querySelector<HTMLElement>(`[data-draft="${draftId}"]`);
    const d = this.state().drafts[draftId];
    if (el && d) this.fillDraft(el, d);
  }

  private fillDraft(el: HTMLElement, d: Draft) {
    const cand = d.candidates[d.index];
    const body =
      d.status === 'loading'
        ? '<span class="spinner"></span> Writing…'
        : d.status === 'error'
          ? `<span class="err">${esc(d.error ?? 'Failed')}</span>`
          : cand
            ? esc(cand.text)
            : '<em>No suggestion yet</em>';
    const nav = d.candidates.length > 1
      ? `<span class="draft-nav"><button data-action="prev" ${d.index === 0 ? 'disabled' : ''}>‹</button>` +
        `${d.index + 1}/${d.candidates.length}` +
        `<button data-action="next" ${d.index === d.candidates.length - 1 ? 'disabled' : ''}>›</button></span>`
      : '';
    const oldPrompt = cand && cand.prompt !== d.prompt && d.status !== 'loading'
      ? `<span class="draft-old">from: “${esc(cand.prompt)}”</span>` : '';
    el.innerHTML =
      `<span class="draft-head"><span class="ai-badge">@ai</span>` +
      `<input class="draft-prompt" value="${esc(d.prompt)}" aria-label="Draft instruction" />` +
      `<button data-action="regenerate" title="Generate again with this instruction (Enter)">↻ Regenerate</button></span>` +
      `<span class="draft-body ${d.status}">${body}</span>` +
      `<span class="draft-foot">${nav}${oldPrompt}<span class="grow"></span>` +
      `<button data-action="discard" class="ghost">Discard</button>` +
      `<button data-action="accept" class="primary" ${cand && d.status !== 'loading' ? '' : 'disabled'}>Accept</button></span>`;
  }
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
