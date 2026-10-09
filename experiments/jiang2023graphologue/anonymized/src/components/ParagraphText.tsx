import type { ExtractedParagraph } from "../shared/types";

interface Props {
  extracted: ExtractedParagraph;
  highlightSpans: [number, number][];
  onSpanSelect?: (start: number, end: number) => void;
  onEntityClick?: (id: string) => void;
  onRelationClick?: (id: string) => void;
}

/** r5 item rendered as prose; entity mentions underlined, relation phrases italic, highlights (r35/r40/r53) marked. */
export function ParagraphText({ extracted, highlightSpans, onSpanSelect, onEntityClick, onRelationClick }: Props) {
  const { plain, entities, relations } = extracted;
  const cuts = new Set<number>([0, plain.length]);
  for (const x of [...entities, ...relations]) { cuts.add(x.start); cuts.add(x.end); }
  for (const [s, e] of highlightSpans) { cuts.add(s); cuts.add(e); }
  const points = [...cuts].filter((c) => c >= 0 && c <= plain.length).sort((a, b) => a - b);

  const segs = [];
  for (let i = 0; i < points.length - 1; i++) {
    const s = points[i], e = points[i + 1];
    if (s === e) continue;
    const ent = entities.find((x) => x.start <= s && x.end >= e);
    const rel = relations.find((x) => x.start <= s && x.end >= e);
    const hl = highlightSpans.some(([hs, he]) => hs <= s && he >= e);
    const cls = [ent ? "ent" : "", rel ? "rel" : "", hl ? "hl" : ""].join(" ").trim();
    segs.push(
      <span key={s} data-start={s} className={cls || undefined}
        title={ent ? `$${ent.id}` : rel ? `$${rel.id}: $${rel.source} → $${rel.target}` : undefined}
        onClick={() => {
          if (window.getSelection()?.toString()) return;
          if (ent) onEntityClick?.(ent.id); else if (rel) onRelationClick?.(rel.id);
        }}>
        {plain.slice(s, e)}
      </span>,
    );
  }

  // Process 9: a text selection is mapped to offsets in r5 (r36 selection spatial).
  const onMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !onSpanSelect) return;
    const off = (node: Node | null, o: number) => {
      const el = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null))?.closest("[data-start]") as HTMLElement | null;
      return el ? Number(el.dataset.start) + o : null;
    };
    const a = off(sel.anchorNode, sel.anchorOffset);
    const b = off(sel.focusNode, sel.focusOffset);
    if (a === null || b === null) return;
    onSpanSelect(Math.min(a, b), Math.max(a, b));
  };

  return <p className="ptext" onMouseUp={onMouseUp}>{segs}</p>;
}

/** r4 item shown as source (process 12, "Annotated source" mode), annotations syntax-coloured. */
export function AnnotatedSource({ text }: { text: string }) {
  const parts = text.split(/(\[[^\[\]]*?\(\s*\$[NR]\d+[^)]*\)\s*\])/g);
  return (
    <p className="psource">
      {parts.map((p, i) =>
        i % 2 ? <span key={i} className={/\(\s*\$R/.test(p) ? "src-rel" : "src-ent"}>{p}</span> : <span key={i}>{p}</span>,
      )}
    </p>
  );
}
