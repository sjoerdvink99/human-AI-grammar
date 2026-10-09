// draft: artifact language — the prototype text, assembled from blocks in outline order.
import { useState } from "react";
import type { Actions } from "../state";
import type { Draft, Outline } from "../shared/types";
import { orderedIds, sourceKey } from "../shared/outline";

interface Props {
  outline: Outline;
  draft: Draft;
  pending: Set<string>;
  selectedBlock: string | null;
  actions: Actions;
}

export function DraftEditor({ outline, draft, pending, selectedBlock, actions }: Props) {
  const [editing, setEditing] = useState<string | null>(null); // direct_edit_focus_1
  const [editText, setEditText] = useState("");
  const [sparksOpen, setSparksOpen] = useState<string | null>(null);

  const ids = orderedIds(outline).filter((id) => draft.blocks[id] || pending.has(id));

  if (!ids.length)
    return (
      <div className="draft empty">
        <div className="section-head">
          <span>Draft</span>
        </div>
        <p className="hint">
          No draft yet. Build an outline (select an argument and click <b>Recommend goals</b>), then the draft is generated
          automatically, or with <b>Generate draft</b> in Lazy mode.
        </p>
      </div>
    );

  return (
    <div className="draft">
      <div className="section-head">
        <span>Draft</span>
        <span className="hint">Click a paragraph to select it.</span>
      </div>
      {ids.map((id) => {
        const node = outline.nodes[id];
        const block = draft.blocks[id];
        const isSel = selectedBlock === id;
        const stale = block && block.sourceKey !== sourceKey(node);
        return (
          <div
            key={id}
            id={`block-${id}`}
            className={`block kind-${node.kind} ${isSel ? "selected" : ""} ${stale ? "stale" : ""}`}
            onClick={() => actions.focus(id, "text")}
          >
            {pending.has(id) && <div className="block-pending">generating…</div>}
            {editing === id ? (
              // Process 11: [human modify] direct edit
              <div className="direct-edit" onClick={(e) => e.stopPropagation()}>
                <textarea autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} rows={6} />
                <div className="row">
                  <button
                    className="primary"
                    onClick={() => {
                      actions.replaceBlock(id, editText.trim(), "Direct edit");
                      setEditing(null);
                    }}
                  >
                    Save
                  </button>
                  <button onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <p>{block?.text ?? <span className="hint">(waiting for prototype text)</span>}</p>
            )}
            {stale && <div className="stale-note">Goal changed since this text was generated.</div>}
            {isSel && block && editing !== id && (
              <div className="block-tools" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => {
                    setEditing(id);
                    setEditText(block.text);
                  }}
                >
                  ✎ Direct edit
                </button>
                <button onClick={() => actions.setPanel({ type: "alternatives", nodeId: id })}>⇄ See alternatives</button>
                <button onClick={() => actions.setPanel({ type: "refine", nodeId: id })}>💬 Refine with instruction</button>
                <span className="sparks">
                  <button className="sparks-btn" onClick={() => setSparksOpen(sparksOpen === id ? null : id)}>
                    ⚡ Argumentative Sparks ▾
                  </button>
                  {sparksOpen === id && (
                    <span className="menu">
                      <button onClick={() => { setSparksOpen(null); actions.setPanel({ type: "counterarguments", nodeId: id }); }}>Counterarguments</button>
                      <button onClick={() => { setSparksOpen(null); actions.setPanel({ type: "fallacies", nodeId: id }); }}>Logical weaknesses</button>
                      <button onClick={() => { setSparksOpen(null); actions.setPanel({ type: "evidence", nodeId: id }); }}>Supporting evidence</button>
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
