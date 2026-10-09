import { useMemo } from 'react';
import { findSpans } from '../../shared/text';

export type SpanKind = 'node' | 'candidate' | 'suggestion' | 'picked' | 'focus';

export interface TranscriptItem {
  key: string;
  label: string;
  kind: SpanKind;
}

interface Props {
  transcript: string;
  items: TranscriptItem[];
  onItemClick?: (item: TranscriptItem) => void;
  /** free highlighting of arbitrary text spans (process 1) */
  onHighlight?: (text: string) => void;
}

export function TranscriptView({ transcript, items, onItemClick, onHighlight }: Props) {
  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const parts = useMemo(() => {
    const spans = findSpans(
      transcript,
      items.map((i) => ({ key: i.key, label: i.label })),
    );
    const out: ({ text: string } | { text: string; item: TranscriptItem })[] = [];
    let pos = 0;
    for (const s of spans) {
      if (s.start > pos) out.push({ text: transcript.slice(pos, s.start) });
      out.push({ text: transcript.slice(s.start, s.end), item: byKey.get(s.key)! });
      pos = s.end;
    }
    if (pos < transcript.length) out.push({ text: transcript.slice(pos) });
    return out;
  }, [transcript, items, byKey]);

  const handleMouseUp = () => {
    if (!onHighlight) return;
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text && text.length <= 60 && !text.includes('\n')) {
      onHighlight(text);
      sel?.removeAllRanges();
    }
  };

  return (
    <div className="transcript" onMouseUp={handleMouseUp}>
      {parts.map((p, i) =>
        'item' in p ? (
          <span
            key={i}
            className={`ent ent-${p.item.kind}`}
            title={p.item.label}
            onClick={(e) => {
              e.stopPropagation();
              onItemClick?.(p.item);
            }}
          >
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </div>
  );
}
