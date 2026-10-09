// Process 4: [human modify] the map element selected as r14.
import { useEffect, useState } from "react";
import { RELATIONS, type ConceptGraph, type EditSelection, type Relation } from "../../shared/types";
import { deleteEdge, deleteNode, renameNode, reverseEdge, updateEdge } from "../../shared/mapEdits";

interface Props {
  r5: ConceptGraph;
  r14: EditSelection;
  setR5: (g: ConceptGraph) => void;
  clear: () => void;
}

export function Inspector({ r5, r14, setR5, clear }: Props) {
  const node = r14?.kind === "node" ? r5.nodes.find((n) => n.id === r14.id) : undefined;
  const edge = r14?.kind === "edge" ? r5.edges.find((e) => e.id === r14.id) : undefined;
  const [label, setLabel] = useState("");
  const [prop, setProp] = useState("");
  useEffect(() => setLabel(node?.label ?? ""), [node?.id, node?.label]);
  useEffect(() => setProp(edge?.proposition ?? ""), [edge?.id, edge?.proposition]);

  if (!node && !edge) return <p className="hint">Click a concept or a link in your map to edit it.</p>;
  const lbl = (id: string) => r5.nodes.find((n) => n.id === id)?.label ?? id;

  if (node)
    return (
      <div className="inspector">
        <h3>Concept</h3>
        <form onSubmit={(e) => (e.preventDefault(), setR5(renameNode(r5, node.id, label)))}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
          <button type="submit" disabled={label.trim() === node.label}>Rename</button>
        </form>
        <p className="hint">{r5.edges.filter((e) => e.source === node.id || e.target === node.id).length} links</p>
        <button className="danger" onClick={() => (setR5(deleteNode(r5, node.id)), clear())}>Delete concept</button>
      </div>
    );

  const e = edge!;
  return (
    <div className="inspector">
      <h3>Link</h3>
      <p>
        <span className="chip">{lbl(e.source)}</span> → <span className="chip">{lbl(e.target)}</span>
      </p>
      <label>
        Relation{" "}
        <select value={e.relation} onChange={(ev) => setR5(updateEdge(r5, e.id, { relation: ev.target.value as Relation }))}>
          {RELATIONS.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      <label className="block">
        Proposition
        <textarea rows={3} value={prop} placeholder="(generated from the relation when empty)" onChange={(ev) => setProp(ev.target.value)} />
      </label>
      <div className="row">
        <button onClick={() => setR5(updateEdge(r5, e.id, { proposition: prop.trim() || undefined }))}>Save text</button>
        <button onClick={() => setR5(reverseEdge(r5, e.id))}>Reverse</button>
        <button className="danger" onClick={() => (setR5(deleteEdge(r5, e.id)), clear())}>Delete link</button>
      </div>
    </div>
  );
}
