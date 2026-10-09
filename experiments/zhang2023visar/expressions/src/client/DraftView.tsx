// draft: artifact language, rendered block by block.
// Selecting text produces a SpanSelection (all *_focus_1 selections) and opens a floating toolbar.
// P11: [human select] direct_edit_focus_1 -> [human modify] draft — "Edit" turns a block into a text field.
// P15: [human select] text_focus_1 — any selection or click reports its block so App can match it to the outline.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Draft, DraftBlock, SpanSelection } from "../shared/draft.ts";

export type Tool = "elaborate" | "counter" | "fallacy" | "evidence" | "alternative" | "refine";

export const TOOL_LABEL: Record<Tool, string> = {
  elaborate: "Elaborate",
  counter: "Counterarguments",
  fallacy: "Check fallacies",
  evidence: "Find evidence",
  alternative: "Alternatives",
  refine: "Refine",
};

interface Props {
  draft: Draft;
  orphanIds: Set<string>;
  staleBlockIds: Set<string>;
  highlightedBlockId: string | null;
  focus: SpanSelection | null;
  onSelectSpan: (span: SpanSelection | null) => void;
  onClickBlock: (blockId: string) => void;
  onTool: (tool: Tool, span: SpanSelection) => void;
  onDirectEdit: (blockId: string, text: string) => void;
}

function spanFromSelection(root: HTMLElement): SpanSelection | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const startEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>("[data-block-id]");
  if (!startEl || !root.contains(startEl)) return null;
  const pre = document.createRange();
  pre.setStart(startEl, 0);
  pre.setEnd(range.startContainer, range.startOffset);
  const full = startEl.textContent ?? "";
  let start = pre.toString().length;
  // a selection that runs past this block is clipped to the block
  let end = startEl.contains(range.endContainer) ? start + range.toString().length : full.length;
  end = Math.min(end, full.length);
  // trim whitespace at the edges
  while (start < end && /\s/.test(full[start])) start++;
  while (end > start && /\s/.test(full[end - 1])) end--;
  if (end <= start) return null;
  return { blockId: startEl.dataset.blockId!, start, end, text: full.slice(start, end) };
}

export function DraftView(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{ span: SpanSelection; x: number; y: number } | null>(null);

  // the toolbar is fixed to the viewport, so hide it when the draft scrolls
  useEffect(() => {
    const scroller = root.current?.closest(".col");
    if (!pending || !scroller) return;
    const hide = () => setPending(null);
    scroller.addEventListener("scroll", hide);
    return () => scroller.removeEventListener("scroll", hide);
  }, [pending]);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const onMouseUp = (e: MouseEvent) => {
    if (!root.current || (e.target as HTMLElement).closest(".toolbar, .block-tools, textarea")) return;
    const span = spanFromSelection(root.current);
    if (span) {
      const rect = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
      setPending({ span, ...toolbarPos(rect) });
      props.onSelectSpan(span);
    } else {
      setPending(null);
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-block-id]");
      if (el) props.onClickBlock(el.dataset.blockId!);
    }
  };

  const selectWholeBlock = (b: DraftBlock) => {
    const span = { blockId: b.id, start: 0, end: b.text.length, text: b.text };
    props.onSelectSpan(span);
    const el = root.current?.querySelector<HTMLElement>(`[data-block-id="${b.id}"]`);
    if (el && root.current) {
      const r = el.getBoundingClientRect();
      setPending({ span, ...toolbarPos(r) });
    }
  };

  const renderText = (b: DraftBlock) => {
    const f = props.focus ?? pending?.span;
    if (f && f.blockId === b.id && b.text.slice(f.start, f.end) === f.text) {
      return (
        <>
          {b.text.slice(0, f.start)}
          <mark>{f.text}</mark>
          {b.text.slice(f.end)}
        </>
      );
    }
    return b.text;
  };

  return (
    <div className="draft" ref={root} onMouseUp={onMouseUp}>
      {props.draft.blocks.map((b) => {
        const cls = [
          "block",
          `block-${b.kind}`,
          props.highlightedBlockId === b.id ? "highlight" : "",
          props.orphanIds.has(b.id) ? "orphan" : "",
          props.staleBlockIds.has(b.id) ? "stale-block" : "",
        ].join(" ");
        const Tag = b.kind === "heading" ? "h3" : "p";
        return (
          <div key={b.id} className={cls}>
            {editing?.id === b.id ? (
              <div className="direct-edit">
                <textarea autoFocus value={editing.text} onChange={(e) => setEditing({ id: b.id, text: e.target.value })} rows={b.kind === "heading" ? 1 : 7} />
                <div className="row">
                  <button
                    className="primary small"
                    onClick={() => {
                      props.onDirectEdit(b.id, editing.text.trim());
                      setEditing(null);
                    }}
                  >
                    Save
                  </button>
                  <button className="small" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <>
                <Tag data-block-id={b.id}>
                  {renderText(b)}
                </Tag>
                <span className="block-tools">
                  {b.kind !== "heading" && (
                    <button className="small" title="Select this paragraph" onClick={() => selectWholeBlock(b)}>
                      ¶
                    </button>
                  )}
                  <button className="small" title="Edit directly" onClick={() => setEditing({ id: b.id, text: b.text })}>
                    ✎
                  </button>
                </span>
                {props.orphanIds.has(b.id) && <div className="block-note">Outline item removed — this block is dropped on the next draft update.</div>}
                {props.staleBlockIds.has(b.id) && <div className="block-note">Outline item changed since this was written.</div>}
              </>
            )}
          </div>
        );
      })}

      {pending && (
        <div className="toolbar" style={{ left: pending.x, top: pending.y }} onMouseDown={(e) => e.preventDefault()}>
          {(Object.keys(TOOL_LABEL) as Tool[]).map((t) => (
            <button
              key={t}
              onClick={() => {
                props.onTool(t, pending.span);
                setPending(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              {TOOL_LABEL[t]}
            </button>
          ))}
          <button
            onClick={() => {
              const b = props.draft.blocks.find((x) => x.id === pending.span.blockId);
              if (b) setEditing({ id: b.id, text: b.text });
              setPending(null);
            }}
          >
            Edit
          </button>
          <button className="x" title="Close" onClick={() => { setPending(null); props.onSelectSpan(null); }}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}

const TOOLBAR_W = 640;
const TOOLBAR_H = 40;
/** viewport position for the floating toolbar: above the selection, kept fully on screen */
function toolbarPos(r: DOMRect): { x: number; y: number } {
  const x = Math.min(Math.max(r.left + r.width / 2 - TOOLBAR_W / 2, 8), window.innerWidth - TOOLBAR_W - 8);
  const y = r.top - TOOLBAR_H - 6 >= 8 ? r.top - TOOLBAR_H - 6 : r.bottom + 6;
  return { x, y };
}
