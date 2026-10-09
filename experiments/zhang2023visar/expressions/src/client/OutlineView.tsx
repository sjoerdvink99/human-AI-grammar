// outline: artifact graph, shown as an editable tree.
// P3/P5 [human modify] — edit, add, delete, reorder nodes.
// P16 [human select] outline_focus_1 — clicking a node selects it (App then matches it to the draft).
// P10 [human select] parent_focus_1 — "revise with dependents" on a node that has children.
import { useState } from "react";
import type { Draft } from "../shared/draft.ts";
import { addChildren, deleteNode, moveNode, updateNodeText, type Outline, type OutlineNode } from "../shared/outline.ts";

interface Props {
  outline: Outline;
  draft: Draft | null;
  selectedNodeId: string | null;
  onSelectNode?: (id: string) => void;
  onChange: (o: Outline) => void;
  onReviseDependents?: (id: string) => void;
}

const KIND_LABEL: Record<string, string> = {
  thesis: "Thesis",
  aspect: "Aspect",
  point: "Point",
  counterargument: "Counter",
  evidence: "Evidence",
  goal: "Goal",
};

export function OutlineView(props: Props) {
  return (
    <div className="outline">
      <NodeRow {...props} node={props.outline} depth={0} index={0} siblings={1} />
    </div>
  );
}

function NodeRow(props: Props & { node: OutlineNode; depth: number; index: number; siblings: number }) {
  const { node, outline, draft, depth, onChange } = props;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(node.text);
  const block = draft?.blocks.find((b) => b.nodeId === node.id);
  const stale = draft && node.kind !== "aspect" ? (!block ? "not in draft" : block.sourceText !== node.text ? "changed since drafted" : null) : null;
  const selected = props.selectedNodeId === node.id;

  const startEdit = () => {
    setValue(node.text);
    setEditing(true);
  };
  const save = () => {
    setEditing(false);
    const t = value.trim();
    if (t && t !== node.text) onChange(updateNodeText(outline, node.id, t));
    else setValue(node.text);
  };
  const childKind = node.kind === "thesis" ? "aspect" : "point";

  return (
    <div className="node-wrap">
      <div
        className={`node kind-${node.kind} ${selected ? "selected" : ""}`}
        style={{ marginLeft: depth * 16 }}
        onClick={() => !editing && props.onSelectNode?.(node.id)}
      >
        <span className={`badge kind-${node.kind}`}>{KIND_LABEL[node.kind]}</span>
        {editing ? (
          <textarea
            autoFocus
            className="node-edit"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") {
                setValue(node.text);
                setEditing(false);
              }
            }}
          />
        ) : (
          <span className="node-text" onDoubleClick={startEdit}>
            {node.text}
          </span>
        )}
        {stale && <span className="stale" title={stale}>●</span>}
        <span className="node-actions" onClick={(e) => e.stopPropagation()}>
          <button title="Edit" onClick={startEdit}>✎</button>
          <button title={`Add ${childKind}`} onClick={() => onChange(addChildren(outline, node.id, childKind, [childKind === "aspect" ? "New aspect" : "New point"]).outline)}>
            +
          </button>
          {depth > 0 && (
            <>
              <button title="Move up" disabled={props.index === 0} onClick={() => onChange(moveNode(outline, node.id, -1))}>↑</button>
              <button title="Move down" disabled={props.index === props.siblings - 1} onClick={() => onChange(moveNode(outline, node.id, 1))}>↓</button>
              <button title="Delete" onClick={() => onChange(deleteNode(outline, node.id))}>✕</button>
            </>
          )}
          {props.onReviseDependents && node.children.length > 0 && (
            <button title="Revise this item and update the items that depend on it" onClick={() => props.onReviseDependents!(node.id)}>
              ⤵
            </button>
          )}
        </span>
      </div>
      {node.children.map((c, i) => (
        <NodeRow key={c.id} {...props} node={c} depth={depth + 1} index={i} siblings={node.children.length} />
      ))}
    </div>
  );
}
