// r1 (document) and r2 (highlights). Process 1 / end of process 6: [human select] on the text.
import { useEffect, useRef, useState } from 'react';
import type { Document, Highlight } from '../shared/types';

interface Props {
  doc: Document | null;
  highlights: Highlight[];
  onAddHighlight: (h: Highlight) => void;
}

function offsetWithin(root: Node, node: Node, offset: number): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n === node) return total + offset;
    total += n.textContent?.length ?? 0;
  }
  return -1;
}

export function Reader({ doc, highlights, onAddHighlight }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{ start: number; end: number; x: number; y: number } | null>(null);

  useEffect(() => setPending(null), [doc?.id]);

  function onMouseUp() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !ref.current || !doc) return setPending(null);
    const range = sel.getRangeAt(0);
    if (!ref.current.contains(range.startContainer) || !ref.current.contains(range.endContainer)) return setPending(null);
    let start = offsetWithin(ref.current, range.startContainer, range.startOffset);
    let end = offsetWithin(ref.current, range.endContainer, range.endOffset);
    if (start < 0 || end < 0) return;
    if (start > end) [start, end] = [end, start];
    // trim whitespace
    while (start < end && /\s/.test(doc.text[start])) start++;
    while (end > start && /\s/.test(doc.text[end - 1])) end--;
    if (end - start < 3) return setPending(null);
    const rect = range.getBoundingClientRect();
    const box = ref.current.getBoundingClientRect();
    setPending({ start, end, x: rect.left - box.left + rect.width / 2, y: rect.top - box.top + ref.current.scrollTop });
  }

  function commit() {
    if (!pending || !doc) return;
    onAddHighlight({
      id: `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      docId: doc.id, docTitle: doc.title, start: pending.start, end: pending.end,
      text: doc.text.slice(pending.start, pending.end),
    });
    setPending(null);
    window.getSelection()?.removeAllRanges();
  }

  if (!doc) return <div className="empty">Open a document from the library to start reading.</div>;

  // render text with <mark> segments for highlights of this doc
  const marks = highlights.filter((h) => h.docId === doc.id).sort((a, b) => a.start - b.start);
  const bounds = new Set<number>([0, doc.text.length]);
  for (const h of marks) { bounds.add(h.start); bounds.add(h.end); }
  const cuts = [...bounds].sort((a, b) => a - b);
  const segs = cuts.slice(0, -1).map((s, i) => {
    const e = cuts[i + 1];
    const hl = marks.some((h) => h.start <= s && h.end >= e);
    const text = doc.text.slice(s, e);
    return hl ? <mark key={s}>{text}</mark> : <span key={s}>{text}</span>;
  });

  return (
    <div className="reader">
      <h2>{doc.title}</h2>
      <div className="doc-text" ref={ref} onMouseUp={onMouseUp}>
        {segs}
        {pending && (
          <button className="hl-btn" style={{ left: pending.x, top: pending.y - 34 }} onMouseDown={(e) => e.preventDefault()} onClick={commit}>
            Highlight
          </button>
        )}
      </div>
      <p className="hint">Select text to highlight it.</p>
    </div>
  );
}
