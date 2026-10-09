import { useEffect, useState } from 'react';
import { RELATION_CLASSES, RELATION_INFO, type RelationClass } from '../../shared/relations';
import type { Annotation, KnowledgeGraph } from '../../shared/types';

interface Props {
  graph: KnowledgeGraph;
  annotation: Annotation | null;
  onRename: (id: string, label: string) => void;
  onRemoveNode: (id: string) => void;
  onSetRelation: (id: string, r: RelationClass) => void;
  onReverse: (id: string) => void;
  onRemoveEdge: (id: string) => void;
  onClear: () => void;
}

/** Process 4 side panel: [human select] → [human modify], repeated. */
export function RevisePanel({ graph, annotation, onRename, onRemoveNode, onSetRelation, onReverse, onRemoveEdge, onClear }: Props) {
  const node = annotation?.kind === 'node' ? graph.nodes.find((n) => n.id === annotation.id) : undefined;
  const edge = annotation?.kind === 'edge' ? graph.edges.find((e) => e.id === annotation.id) : undefined;
  const [name, setName] = useState('');
  useEffect(() => setName(node?.label ?? ''), [node?.id, node?.label]);
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;

  return (
    <div className="panel">
      <h3>4 · Revise graph annotations</h3>
      {!node && !edge && <p className="hint">Click a concept or relation in the graph, or a highlighted concept in the transcript, to edit or remove it.</p>}
      {node && (
        <>
          <h4>Concept</h4>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              onRename(node.id, name);
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={!name.trim() || name.trim() === node.label}>
              Rename
            </button>
          </form>
          <p className="hint">
            {graph.edges.filter((e) => e.source === node.id || e.target === node.id).length} relation(s) · appears in{' '}
            {node.sentences.length} sentence(s)
          </p>
          <button className="danger" onClick={() => onRemoveNode(node.id)}>
            Remove concept and its relations
          </button>
        </>
      )}
      {edge && (
        <>
          <h4>Relation</h4>
          <p>
            <b>{label(edge.source)}</b> <i>{RELATION_INFO[edge.relation].phrase}</i> <b>{label(edge.target)}</b>
          </p>
          <label>
            Type:{' '}
            <select value={edge.relation} onChange={(e) => onSetRelation(edge.id, e.target.value as RelationClass)}>
              {RELATION_CLASSES.map((c) => (
                <option key={c} value={c}>
                  {RELATION_INFO[c].label}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button onClick={() => onReverse(edge.id)}>⇄ Reverse direction</button>
            <button className="danger" onClick={() => onRemoveEdge(edge.id)}>
              Remove relation
            </button>
          </div>
        </>
      )}
      {(node || edge) && (
        <button className="link" onClick={onClear}>
          Deselect
        </button>
      )}
    </div>
  );
}
