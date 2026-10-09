// r13_2 (labeled cluster tree) as a collapsible outline.
// P3 [human select]: click a cluster -> r15 (focused cluster).
// P4 [human select]: tick clusters -> r18* (to compose into the outline); clusters can also be dragged.
import { useState, type DragEvent } from "react";
import type { ClusterNode, Exploration } from "../../shared/types.ts";

interface Props {
  x: Exploration;
  focusedId: string | null;
  checked: Set<string>;
  onFocus: (id: string) => void;
  onToggle: (id: string) => void;
}

export function ClusterTree({ x, focusedId, checked, onFocus, onToggle }: Props) {
  return (
    <ul className="tree">
      {x.tree.children.map((c) => (
        <TreeNode key={c.id} node={c} x={x} depth={0} focusedId={focusedId} checked={checked} onFocus={onFocus} onToggle={onToggle} />
      ))}
    </ul>
  );
}

function TreeNode({ node, x, depth, ...p }: { node: ClusterNode; x: Exploration; depth: number } & Omit<Props, "x">) {
  const [open, setOpen] = useState(depth === 0);
  const drag = (e: DragEvent) => {
    e.dataTransfer.setData("application/x-cluster", JSON.stringify({ explorationId: x.id, clusterId: node.id }));
    e.dataTransfer.effectAllowed = "copy";
  };
  if (node.snippetId) {
    const s = x.snippets[node.snippetId];
    const paper = x.papers[s.paperId];
    return (
      <li className={`leaf ${p.focusedId === node.id ? "focused" : ""}`} draggable onDragStart={drag}>
        <input type="checkbox" checked={p.checked.has(node.id)} onChange={() => p.onToggle(node.id)} />
        <span className="leaf-text" onClick={() => p.onFocus(node.id)} title={s.text}>
          {s.text.length > 110 ? s.text.slice(0, 110) + "…" : s.text}
          {paper && <em className="muted"> — {paper.title.slice(0, 50)}</em>}
        </span>
      </li>
    );
  }
  return (
    <li className={`cluster ${p.focusedId === node.id ? "focused" : ""}`}>
      <div className="cluster-row" draggable onDragStart={drag}>
        <button className="twisty" onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"}>
          {open ? "▾" : "▸"}
        </button>
        <input type="checkbox" checked={p.checked.has(node.id)} onChange={() => p.onToggle(node.id)} />
        <span className="cluster-label" onClick={() => p.onFocus(node.id)} title={node.summary}>
          {node.label}
        </span>
        <span className="badge">{node.size}</span>
      </div>
      {open && (
        <ul>
          {node.children.map((c) => (
            <TreeNode key={c.id} node={c} x={x} depth={depth + 1} {...p} />
          ))}
        </ul>
      )}
    </li>
  );
}
