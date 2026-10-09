// Process 3 (loop): (r4) → [human specify] r8 kind → [human generate] r9 node record → [tool_1 modify] → (r4)
import { useEffect, useState } from "react";
import { NODE_KINDS, type NodeKind } from "../../shared/types";
import { addManualNode, ROOT_ID } from "../../shared/tools";
import type { Shared } from "../App";
import { KIND_COLORS } from "../GraphView";

export function ManualPanel({ s }: { s: Shared }) {
  const [kind, setKind] = useState<NodeKind>("idea"); // r8
  const [title, setTitle] = useState(""); // r9.title
  const [description, setDescription] = useState(""); // r9.description
  const [parentId, setParentId] = useState(ROOT_ID); // r9.parentId

  // Convenience default: put the node under the node the user is looking at.
  useEffect(() => {
    if (s.selection.length === 1) setParentId(s.selection[0]);
  }, [s.selection]);

  const add = () =>
    s.run("Adding node", () => {
      s.setGraph(addManualNode(s.graph, { kind, title, description, parentId }));
      setTitle("");
      setDescription("");
    });

  return (
    <section className="panel">
      <h3>Add a node yourself</h3>
      <div className="segmented small" role="radiogroup" aria-label="Node kind">
        {NODE_KINDS.map((k) => (
          <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)} style={{ borderBottomColor: KIND_COLORS[k] }}>
            {k}
          </button>
        ))}
      </div>
      <input placeholder="Title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      <textarea rows={2} placeholder="Description (optional)" value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} />
      <label className="field">
        Under
        <select value={parentId} onChange={(e) => setParentId(e.target.value)}>
          {s.graph.nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.kind === "root" ? "◎ " : ""}
              {n.title}
            </option>
          ))}
        </select>
      </label>
      <button disabled={!!s.busy || !title.trim()} onClick={add}>Add {kind}</button>
    </section>
  );
}
