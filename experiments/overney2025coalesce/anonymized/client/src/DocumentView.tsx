// r5 document view. P3 (direct editing) and the [human select] of spans for P4/P5/P6.
import { useState } from "react";
import type { Doc, Selection } from "../../shared/types.ts";

function offsetIn(container: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(container);
  r.setEnd(node, offset);
  return r.toString().length;
}

export function DocumentView({
  doc,
  selection,
  onSelect,
  onCommit,
  highlight,
  focusId,
}: {
  doc: Doc;
  selection: Selection | null;
  onSelect: (s: Selection | null) => void;
  onCommit: (doc: Doc) => void;
  highlight: Record<string, number>; // paragraphId → strength for the selected label
  focusId: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);

  function handleMouseUp(pid: string, el: HTMLElement) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    const start = offsetIn(el, range.startContainer, range.startOffset);
    const end = offsetIn(el, range.endContainer, range.endOffset);
    const p = doc.paragraphs.find((x) => x.id === pid)!;
    const text = p.text.slice(start, end);
    if (text.trim()) onSelect({ paragraphId: pid, start, end, text });
  }

  return (
    <div className="document">
      {editingTitle ? (
        <input
          className="title-input"
          autoFocus
          defaultValue={doc.title}
          onBlur={(e) => {
            setEditingTitle(false);
            if (e.target.value !== doc.title) onCommit({ ...doc, title: e.target.value });
          }}
        />
      ) : (
        <h1 onDoubleClick={() => setEditingTitle(true)} title="Double-click to edit">{doc.title}</h1>
      )}
      {doc.paragraphs.map((p, i) => {
        const isSel = selection?.paragraphId === p.id;
        const h = highlight[p.id];
        return (
          <div
            key={p.id}
            id={`para-${p.id}`}
            className={`para ${isSel ? "selected" : ""} ${focusId === p.id ? "focus" : ""}`}
            style={h ? { boxShadow: `inset 4px 0 0 rgba(217, 119, 6, ${0.25 + 0.75 * h})` } : undefined}
          >
            <div className="para-gutter">
              <span className="para-num">{i + 1}</span>
              <button
                className="icon"
                title="Select whole paragraph"
                onClick={() => onSelect({ paragraphId: p.id, start: 0, end: p.text.length, text: p.text })}
              >
                ¶
              </button>
              <button
                className="icon"
                title="Edit paragraph"
                onClick={() => {
                  setEditing(p.id);
                  setDraft(p.text);
                }}
              >
                ✎
              </button>
            </div>
            {editing === p.id ? (
              <div className="para-edit">
                <textarea autoFocus rows={Math.max(4, Math.ceil(draft.length / 80))} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <div className="row">
                  <button
                    className="primary"
                    onClick={() => {
                      setEditing(null);
                      if (draft !== p.text) onCommit({ ...doc, paragraphs: doc.paragraphs.map((x) => (x.id === p.id ? { ...x, text: draft } : x)) });
                    }}
                  >
                    Save
                  </button>
                  <button onClick={() => setEditing(null)}>Cancel</button>
                  <button
                    className="danger"
                    disabled={doc.paragraphs.length < 2}
                    onClick={() => {
                      setEditing(null);
                      onCommit({ ...doc, paragraphs: doc.paragraphs.filter((x) => x.id !== p.id) });
                    }}
                  >
                    Delete paragraph
                  </button>
                </div>
              </div>
            ) : (
              <p onMouseUp={(e) => handleMouseUp(p.id, e.currentTarget)}>
                {isSel && selection ? (
                  <>
                    {p.text.slice(0, selection.start)}
                    <mark>{p.text.slice(selection.start, selection.end)}</mark>
                    {p.text.slice(selection.end)}
                  </>
                ) : (
                  p.text
                )}
              </p>
            )}
          </div>
        );
      })}
      <button
        className="add-para"
        onClick={() => {
          const n = Math.max(0, ...doc.paragraphs.map((p) => Number(p.id.replace(/\D/g, "")) || 0)) + 1;
          const id = `p${n}`;
          onCommit({ ...doc, paragraphs: [...doc.paragraphs, { id, text: "New paragraph." }] });
          setEditing(id);
          setDraft("New paragraph.");
        }}
      >
        + Add paragraph
      </button>
    </div>
  );
}
