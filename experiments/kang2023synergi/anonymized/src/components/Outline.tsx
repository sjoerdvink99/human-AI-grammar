// r17 (artifact graph): the user's outline.
// P4 [human compose]: drop clusters onto a heading (or use "Add to outline").
// P5 [human modify]: edit text, move, indent/outdent, delete, add headings, drag to reparent.
import { useState, type ReactNode, type DragEvent } from "react";
import type { OutlineNode } from "../../shared/types.ts";

export interface OutlineActions {
  edit: (id: string, text: string) => void;
  remove: (id: string) => void;
  move: (id: string, d: -1 | 1) => void;
  indent: (id: string) => void;
  outdent: (id: string) => void;
  addHeading: (parentId: string) => void;
  reparent: (id: string, targetId: string) => void;
  dropCluster: (payload: { explorationId: string; clusterId: string }, targetId: string) => void;
}

export function Outline({ root, actions }: { root: OutlineNode; actions: OutlineActions }) {
  return (
    <div className="outline">
      <DropZone targetId={root.id} actions={actions} className="outline-root">
        {root.children.length === 0 && <p className="muted">Empty. Tick clusters and click “Add to outline”, or drag clusters here.</p>}
        <ul>
          {root.children.map((c) => (
            <Item key={c.id} node={c} actions={actions} />
          ))}
        </ul>
      </DropZone>
      <button className="link" onClick={() => actions.addHeading(root.id)}>+ Add heading</button>
    </div>
  );
}

function DropZone({ targetId, actions, className, children }: { targetId: string; actions: OutlineActions; className?: string; children: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`${className ?? ""} ${over ? "drop-over" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-cluster") || e.dataTransfer.types.includes("application/x-outline")) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const c = e.dataTransfer.getData("application/x-cluster");
        const o = e.dataTransfer.getData("application/x-outline");
        if (c) actions.dropCluster(JSON.parse(c), targetId);
        else if (o) actions.reparent(o, targetId);
      }}
    >
      {children}
    </div>
  );
}

function Item({ node, actions }: { node: OutlineNode; actions: OutlineActions }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.text);
  const [collapsed, setCollapsed] = useState(false);
  const save = () => {
    setEditing(false);
    if (draft.trim() && draft !== node.text) actions.edit(node.id, draft.trim());
    else setDraft(node.text);
  };
  const body = (
    <div
      className={`o-row ${node.kind}`}
      draggable={!editing}
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData("application/x-outline", node.id);
      }}
    >
      {node.kind === "heading" && node.children.length > 0 ? (
        <button className="twisty" onClick={() => setCollapsed(!collapsed)}>{collapsed ? "▸" : "▾"}</button>
      ) : (
        <span className="twisty-space">{node.kind === "snippet" ? "•" : ""}</span>
      )}
      {editing ? (
        node.kind === "heading" ? (
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
        ) : (
          <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} />
        )
      ) : (
        <span className="o-text" onDoubleClick={() => { setDraft(node.text); setEditing(true); }} title="Double-click to edit">
          {node.text}
          {node.papers && node.papers.length > 0 && (
            <span className="muted o-cite"> — {node.papers.map((p) => `${p.authors?.[0]?.split(" ").pop() ?? p.title.slice(0, 20)} ${p.year ?? ""}`).join("; ")}</span>
          )}
        </span>
      )}
      <span className="o-tools">
        <button className="icon" title="Edit" onClick={() => { setDraft(node.text); setEditing(true); }}>✎</button>
        <button className="icon" title="Move up" onClick={() => actions.move(node.id, -1)}>↑</button>
        <button className="icon" title="Move down" onClick={() => actions.move(node.id, 1)}>↓</button>
        <button className="icon" title="Outdent" onClick={() => actions.outdent(node.id)}>⇤</button>
        <button className="icon" title="Indent" onClick={() => actions.indent(node.id)}>⇥</button>
        {node.kind === "heading" && <button className="icon" title="Add sub-heading" onClick={() => actions.addHeading(node.id)}>+</button>}
        <button className="icon" title="Delete" onClick={() => actions.remove(node.id)}>×</button>
      </span>
    </div>
  );
  return (
    <li>
      {node.kind === "heading" ? (
        <DropZone targetId={node.id} actions={actions}>
          {body}
        </DropZone>
      ) : (
        body
      )}
      {!collapsed && node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <Item key={c.id} node={c} actions={actions} />
          ))}
        </ul>
      )}
    </li>
  );
}
