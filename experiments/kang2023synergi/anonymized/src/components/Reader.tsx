// r1 (artifact language) rendered as prose. P1/P6 [human select]: mouse-select text -> r2 highlight.
import { useRef, useState, type ReactNode } from "react";
import type { Doc, Highlight } from "../../shared/types.ts";

interface Props {
  doc: Doc;
  highlights: Highlight[];
  checked: Set<string>;
  onAddHighlight: (h: Highlight) => void;
  onToggle: (id: string) => void;
}

export function Reader({ doc, highlights, checked, onAddHighlight, onToggle }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{ start: number; end: number; text: string; x: number; y: number } | null>(null);

  function onMouseUp() {
    const sel = window.getSelection();
    const el = ref.current;
    if (!sel || sel.isCollapsed || !el || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) {
      setPending(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    let start = pre.toString().length;
    let end = start + range.toString().length;
    // trim whitespace
    while (start < end && /\s/.test(doc.text[start])) start++;
    while (end > start && /\s/.test(doc.text[end - 1])) end--;
    if (end - start < 3) return setPending(null);
    const rect = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    setPending({ start, end, text: doc.text.slice(start, end), x: rect.left - box.left + rect.width / 2, y: rect.top - box.top - 8 });
  }

  function commit() {
    if (!pending) return;
    onAddHighlight({ id: "h" + Date.now().toString(36), docId: doc.id, start: pending.start, end: pending.end, text: pending.text });
    setPending(null);
    window.getSelection()?.removeAllRanges();
  }

  // render text with non-overlapping highlights (earlier ones win on overlap)
  const sorted = [...highlights].sort((a, b) => a.start - b.start);
  const parts: ReactNode[] = [];
  let pos = 0;
  for (const h of sorted) {
    if (h.start < pos) continue;
    if (h.start > pos) parts.push(doc.text.slice(pos, h.start));
    parts.push(
      <mark
        key={h.id}
        className={checked.has(h.id) ? "hl checked" : "hl"}
        title="Click to include/exclude this highlight from exploration"
        onClick={() => onToggle(h.id)}
      >
        {doc.text.slice(h.start, h.end)}
      </mark>,
    );
    pos = h.end;
  }
  parts.push(doc.text.slice(pos));

  return (
    <div className="reader">
      <h2 className="doc-title">{doc.title}</h2>
      {doc.meta && <div className="doc-meta">{doc.meta}</div>}
      <div className="doc-text-wrap">
        <div className="doc-text" ref={ref} onMouseUp={onMouseUp}>
          {parts}
        </div>
        {pending && (
          <button className="hl-pop" style={{ left: pending.x, top: pending.y }} onMouseDown={(e) => e.preventDefault()} onClick={commit}>
            Highlight
          </button>
        )}
      </div>
    </div>
  );
}
