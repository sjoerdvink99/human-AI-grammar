// outline: artifact graph — the visual outline editor (processes 2, 3, 6, 10, 16).
import { useState } from "react";
import type { Actions } from "../state";
import type { Draft, NodeKind, Outline } from "../shared/types";
import { addNode, descendants, isAncestor, moveSibling, orderedIds, removeNode, reparent, sourceKey, updateNodeText } from "../shared/outline";
import { layoutOutline, NODE_H, NODE_W } from "../shared/layout";

interface Props {
  outline: Outline;
  draft: Draft;
  pending: Set<string>;
  selectedNode: string | null;
  actions: Actions;
}

const KIND_NAMES: Record<NodeKind, string> = {
  claim: "Claim",
  aspect: "Aspect",
  point: "Point",
  counterargument: "Counter",
  evidence: "Evidence",
  goal: "My goal",
};

export function OutlineView({ outline, draft, pending, selectedNode, actions }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const { placed, width, height } = layoutOutline(outline);
  const ids = orderedIds(outline);

  const startEdit = (id: string) => {
    setEditing(id);
    setEditText(outline.nodes[id].text);
  };

  // [human modify] edit a goal description. If the node has descendants, process 10 starts.
  const commitEdit = () => {
    if (!editing) return;
    const id = editing;
    const text = editText.trim();
    setEditing(null);
    if (!text || text === outline.nodes[id]?.text) return;
    actions.setOutline((o) => updateNodeText(o, id, text), "Edited goal");
    if (descendants(outline, id).length) actions.setPanel({ type: "dependents", parentId: id });
  };

  const addChild = (parentId: string | null) => {
    let nid = "";
    actions.setOutline((o) => {
      const r = addNode(o, "New goal", parentId ? "point" : "goal", parentId);
      nid = r.id;
      return r.outline;
    });
    actions.focus(nid, "outline");
    setEditing(nid);
    setEditText("New goal");
  };

  const drop = (targetId: string | null) => {
    if (dragId && dragId !== targetId) actions.setOutline((o) => reparent(o, dragId, targetId), "Moved goal");
    setDragId(null);
    setDropTarget(null);
  };

  return (
    <div className="outline">
      <div className="section-head">
        <span>Visual outline</span>
        <span className="hint">Click to select · double-click to edit · drag onto another goal to connect</span>
        <div className="spacer" />
        <button onClick={() => addChild(null)}>+ New goal</button>
      </div>
      {!ids.length ? (
        <p className="hint pad">
          The outline is empty. Select an argument in the text and click <b>✦ Recommend goals</b>, or add your own goal.
        </p>
      ) : (
        <div
          className="canvas"
          onClick={() => actions.focus(null, "outline")}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => drop(null)}
        >
          <div className="canvas-inner" style={{ width: width + 40, height: height + 40 }}>
            <svg width={width + 40} height={height + 40} className="edges">
              {ids.map((id) => {
                const n = outline.nodes[id];
                if (!n.parentId || !placed[n.parentId]) return null;
                const p = placed[n.parentId];
                const c = placed[id];
                const x1 = p.x + NODE_W, y1 = p.y + NODE_H / 2, x2 = c.x, y2 = c.y + NODE_H / 2;
                const mx = (x1 + x2) / 2;
                return <path key={id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className={`edge kind-${n.kind}`} />;
              })}
            </svg>
            {ids.map((id) => {
              const n = outline.nodes[id];
              const pos = placed[id];
              const block = draft.blocks[id];
              const status = pending.has(id) ? "pending" : !block ? "nodraft" : block.sourceKey !== sourceKey(n) ? "stale" : "ok";
              return (
                <div
                  key={id}
                  id={`node-${id}`}
                  className={`node kind-${n.kind} ${selectedNode === id ? "selected" : ""} ${dropTarget === id ? "drop" : ""}`}
                  style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H }}
                  draggable={editing !== id}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    setDragId(id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragId && dragId !== id && !isAncestor(outline, dragId, id)) setDropTarget(id);
                  }}
                  onDragLeave={() => setDropTarget(null)}
                  onDrop={(e) => {
                    e.stopPropagation();
                    drop(id);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    actions.focus(id, "outline");
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startEdit(id);
                  }}
                  title={n.text}
                >
                  <div className="node-head">
                    <span className="kind">{KIND_NAMES[n.kind]}{n.evidenceType ? ` · ${n.evidenceType}` : ""}</span>
                    <span className={`status ${status}`} title={{ pending: "generating", nodraft: "no draft yet", stale: "draft out of date", ok: "draft up to date" }[status]} />
                  </div>
                  {editing === id ? (
                    <textarea
                      autoFocus
                      className="node-edit"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onBlur={commitEdit}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          commitEdit();
                        }
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  ) : (
                    <div className="node-text">{n.text}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {selectedNode && outline.nodes[selectedNode] && (
        <NodeToolbar id={selectedNode} outline={outline} actions={actions} onEdit={() => startEdit(selectedNode)} onAddChild={() => addChild(selectedNode)} />
      )}
    </div>
  );
}

function NodeToolbar({ id, outline, actions, onEdit, onAddChild }: { id: string; outline: Outline; actions: Actions; onEdit: () => void; onAddChild: () => void }) {
  const n = outline.nodes[id];
  const candidates = orderedIds(outline).filter((c) => c !== id && !isAncestor(outline, id, c));
  return (
    <div className="node-toolbar">
      <span className="sel-label">Selected: <b>{n.text.slice(0, 50)}{n.text.length > 50 ? "…" : ""}</b></span>
      <button onClick={onEdit}>✎ Edit</button>
      <button onClick={onAddChild}>+ Child</button>
      <button onClick={() => actions.setPanel({ type: "recommend", mode: "elaborate", nodeId: id })} title="Model recommends sub-aspects and discussion points">
        ✦ Elaborate
      </button>
      <button onClick={() => actions.setOutline((o) => moveSibling(o, id, -1), "Reordered")}>↑</button>
      <button onClick={() => actions.setOutline((o) => moveSibling(o, id, 1), "Reordered")}>↓</button>
      <select
        value={n.parentId ?? ""}
        onChange={(e) => actions.setOutline((o) => reparent(o, id, e.target.value || null), "Connected goal")}
        title="Connect to a parent goal"
      >
        <option value="">Connect to: (top level)</option>
        {candidates.map((c) => (
          <option key={c} value={c}>
            Connect to: {outline.nodes[c].text.slice(0, 40)}
          </option>
        ))}
      </select>
      <button
        className="danger"
        onClick={() => {
          const k = descendants(outline, id).length;
          if (k && !confirm(`Delete this goal and its ${k} sub-goal(s)?`)) return;
          actions.setOutline((o) => removeNode(o, id), "Deleted goal");
          actions.focus(null, "outline");
        }}
      >
        Delete
      </button>
    </div>
  );
}
