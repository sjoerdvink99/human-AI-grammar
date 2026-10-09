// Processes 4-6: outline (compose / modify), references (tool_6 extract), open a reference (process 6).
import { useState } from "react";
import type { CitationContext, OutlineNode, Reference } from "../../../shared/types";
import { appendChildren, indentNode, moveNode, outdentNode, removeNode, reparent, uid, updateNode } from "../outline";
import { refNumbersFor } from "../tool6";
import { ContextCard } from "./ContextCard";

interface Props {
  outline: OutlineNode;
  references: Reference[];
  contexts: Record<string, CitationContext>;
  canUndo: boolean;
  openingRef?: string;
  onChange: (o: OutlineNode) => void;
  onUndo: () => void;
  onDropThread: (threadId: string, parentId: string) => void;
  onDropContext: (contextId: string, parentId: string) => void;
  onOpenReference: (r: Reference) => void;
}

function Node({ node, depth, p }: { node: OutlineNode; depth: number; p: Props }) {
  const [showCtx, setShowCtx] = useState(false);
  const [over, setOver] = useState(false);
  const nums = refNumbersFor(node, p.references, p.contexts);
  const set = (o: OutlineNode) => p.onChange(o);
  return (
    <li>
      <div
        className={`outline-row ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const t = e.dataTransfer.getData("text/x-thread");
          const c = e.dataTransfer.getData("text/x-context");
          const o = e.dataTransfer.getData("text/x-outline");
          if (t) p.onDropThread(t, node.id);
          else if (c) p.onDropContext(c, node.id);
          else if (o) set(reparent(p.outline, o, node.id));
        }}
      >
        <span
          className="handle"
          draggable
          title="Drag to move under another item"
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData("text/x-outline", node.id);
          }}
        >
          ⠿
        </span>
        <textarea
          className={`depth${Math.min(depth, 3)}`}
          value={node.text}
          rows={Math.max(1, Math.ceil(node.text.length / 60))}
          onChange={(e) => set(updateNode(p.outline, node.id, { text: e.target.value }))}
        />
        {nums.length > 0 && <span className="refnums">[{nums.join(", ")}]</span>}
        <div className="ops">
          {node.contextIds.length > 0 && (
            <button className="icon" title="Show attached citation sentences" onClick={() => setShowCtx(!showCtx)}>
              ❝{node.contextIds.length}
            </button>
          )}
          <button className="icon" title="Move up" onClick={() => set(moveNode(p.outline, node.id, -1))}>↑</button>
          <button className="icon" title="Move down" onClick={() => set(moveNode(p.outline, node.id, 1))}>↓</button>
          <button className="icon" title="Outdent" onClick={() => set(outdentNode(p.outline, node.id))}>←</button>
          <button className="icon" title="Indent" onClick={() => set(indentNode(p.outline, node.id))}>→</button>
          <button className="icon" title="Add sub-item" onClick={() => set(appendChildren(p.outline, node.id, [{ id: uid(), text: "", contextIds: [], children: [] }]))}>
            +
          </button>
          <button className="icon" title="Delete" onClick={() => set(removeNode(p.outline, node.id))}>✕</button>
        </div>
      </div>
      {showCtx &&
        node.contextIds.map((cid) =>
          p.contexts[cid] ? (
            <ContextCard
              key={cid}
              ctx={p.contexts[cid]}
              onRemove={() => set(updateNode(p.outline, node.id, { contextIds: node.contextIds.filter((x) => x !== cid) }))}
            />
          ) : null,
        )}
      {node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <Node key={c.id} node={c} depth={depth + 1} p={p} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OutlinePanel(p: Props) {
  const [over, setOver] = useState(false);
  return (
    <section className="panel outline">
      <div className="panel-head">
        <h3>Outline</h3>
        <button onClick={() => p.onChange(appendChildren(p.outline, p.outline.id, [{ id: uid(), text: "New section", contextIds: [], children: [] }]))}>
          + Section
        </button>
        <button onClick={p.onUndo} disabled={!p.canUndo}>
          ↶ Undo
        </button>
      </div>
      <div
        className={`outline-body ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const t = e.dataTransfer.getData("text/x-thread");
          const c = e.dataTransfer.getData("text/x-context");
          const o = e.dataTransfer.getData("text/x-outline");
          if (t) p.onDropThread(t, p.outline.id);
          else if (c) p.onDropContext(c, p.outline.id);
          else if (o) p.onChange(reparent(p.outline, o, p.outline.id));
        }}
      >
        {!p.outline.children.length && <div className="empty">Drag threads or citation sentences here, or tick them and press “Add to outline”.</div>}
        <ul className="outline-tree">
          {p.outline.children.map((c) => (
            <Node key={c.id} node={c} depth={0} p={p} />
          ))}
        </ul>
      </div>
      <div className="refs">
        <h3>References ({p.references.length})</h3>
        <ol>
          {p.references.map((r) => (
            <li key={r.key} value={r.n}>
              <button className="link" onClick={() => p.onOpenReference(r)} disabled={p.openingRef === r.key} title="Open in reader">
                {r.title}
              </button>
              <small>
                {" "}
                {r.authors.length > 80 ? r.authors.slice(0, 80) + "…" : r.authors}
                {r.year ? ` (${r.year})` : ""}
                {p.openingRef === r.key && " — opening…"}
              </small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
