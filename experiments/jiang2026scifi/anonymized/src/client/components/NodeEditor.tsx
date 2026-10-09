// Process 1: [human expand] (add child) and [human modify] (edit / link columns / move / delete).
import { useEffect, useState } from "react";
import type { ConceptMap, Dataset } from "../../shared/types";
import { addChild, deleteNode, descendants, moveNode, updateNode } from "../state";

interface Props {
  map: ConceptMap;
  dataset: Dataset | null;
  selectedId: string | null;
  commit: (m: ConceptMap) => void;
  onSelect: (id: string | null) => void;
}

export function NodeEditor({ map, dataset, selectedId, commit, onSelect }: Props) {
  const node = selectedId ? map.nodes[selectedId] : null;
  const [label, setLabel] = useState("");
  const [desc, setDesc] = useState("");
  const [childLabel, setChildLabel] = useState("");

  useEffect(() => {
    setLabel(node?.label ?? "");
    setDesc(node?.description ?? "");
  }, [node?.id, node?.label, node?.description]);

  if (!node) return <p className="hint">Select a concept in the map to edit it, or use its “+” handle to add a child.</p>;

  const saveText = () => {
    if (label.trim() && (label !== node.label || desc !== node.description))
      commit(updateNode(map, node.id, { label: label.trim(), description: desc }));
  };
  const toggleCol = (c: string) =>
    commit(
      updateNode(map, node.id, {
        columns: node.columns.includes(c) ? node.columns.filter((x) => x !== c) : [...node.columns, c],
      }),
    );
  const invalidParents = new Set(descendants(map, node.id));

  return (
    <div className="editor">
      <label>
        Label
        <input value={label} onChange={(e) => setLabel(e.target.value)} onBlur={saveText} onKeyDown={(e) => e.key === "Enter" && saveText()} />
      </label>
      <label>
        Description
        <textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={saveText} />
      </label>
      <div className="small">Origin: {node.origin}</div>

      <h4>Add child concept</h4>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const [m, id] = addChild(map, node.id, { label: childLabel.trim() || "New concept" });
          commit(m);
          setChildLabel("");
          onSelect(id);
        }}
      >
        <input placeholder="Child label" value={childLabel} onChange={(e) => setChildLabel(e.target.value)} />
        <button type="submit">Add</button>
      </form>

      {dataset && (
        <>
          <h4>Linked dataset columns</h4>
          <div className="chips">
            {dataset.columns.map((c) => (
              <button key={c} className={`chip ${node.columns.includes(c) ? "on" : ""}`} onClick={() => toggleCol(c)}>
                {c}
              </button>
            ))}
          </div>
        </>
      )}

      {node.parentId && (
        <>
          <h4>Structure</h4>
          <div className="row">
            <label className="inline">
              Move under
              <select value={node.parentId} onChange={(e) => commit(moveNode(map, node.id, e.target.value))}>
                {Object.values(map.nodes)
                  .filter((n) => !invalidParents.has(n.id))
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="danger"
              onClick={() => {
                const parent = node.parentId;
                commit(deleteNode(map, node.id));
                onSelect(parent);
              }}
            >
              Delete subtree
            </button>
          </div>
        </>
      )}
    </div>
  );
}
