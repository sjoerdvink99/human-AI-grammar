import { useRef, useState } from "react";
import { useStore } from "../store";
import { addChildren, findNode } from "../../../shared/outline";

/** r1 source notes. P1 starts here (select r2), P2 edits r1 and adds a selected snippet r10 to r9. */
export function NotesPanel({ onStartOutline }: { onStartOutline: (topic: string) => void }) {
  const { ws, ui, setNotes, commitOutline } = useStore();
  const ta = useRef<HTMLTextAreaElement>(null);
  const [sel, setSel] = useState("");

  const readSel = () => {
    const t = ta.current;
    if (!t) return;
    setSel(t.value.slice(t.selectionStart, t.selectionEnd).trim());
  };

  // P2 [tool compose] r10 → r9_2: add the snippet under the selected node (or the root)
  const addSnippet = () => {
    if (!ws.outline || !sel) return;
    const parentId = ui.selectedNodeId && findNode(ws.outline, ui.selectedNodeId) ? ui.selectedNodeId : ws.outline.id;
    commitOutline(addChildren(ws.outline, parentId, [sel], "notes"));
  };
  const parentName = ws.outline && ui.selectedNodeId ? findNode(ws.outline, ui.selectedNodeId)?.text : ws.outline?.text;

  return (
    <section className="panel notes">
      <header>
        <h2>Notes</h2>
        <span className="hint">source material</span>
      </header>
      <textarea
        ref={ta}
        className="notes-text"
        placeholder="Paste or write your notes, sources, or brief here. Then select the sentence or phrase that states what the piece is about."
        value={ws.notes}
        onChange={(e) => setNotes(e.target.value)}
        onSelect={readSel}
        onMouseUp={readSel}
        onKeyUp={readSel}
      />
      <div className="sel-bar">
        {sel ? (
          <>
            <div className="sel-preview">“{sel.length > 120 ? sel.slice(0, 120) + "…" : sel}”</div>
            <button className="primary" onClick={() => onStartOutline(sel)} title="P1: build an outline around this focus">
              Build outline around this
            </button>
            {ws.outline && (
              <button onClick={addSnippet} title="P2: add the snippet to the outline">
                Add to outline under “{(parentName ?? "").slice(0, 30)}”
              </button>
            )}
          </>
        ) : (
          <div className="hint">Select text in your notes to build an outline around it or add it to the outline.</div>
        )}
      </div>
    </section>
  );
}
