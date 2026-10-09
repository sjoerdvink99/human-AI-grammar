import { RELATION_CLASSES, type Annotation, type KnowledgeGraph, type RelationClass } from '../types.ts';
import { deleteEdge, deleteNode, reverseEdge, updateEdge, updateNode } from '../tools/tool1.ts';

interface Props {
  kg: KnowledgeGraph;
  annotation: Annotation | null; // annotation_1, selected by clicking a node or edge
  onChange: (kg: KnowledgeGraph) => void;
  onDone: () => void;
}

/** Process 4: [human select] annotation → [human modify] knowledge_graph; loops. */
export function AnnotatePanel({ kg, annotation, onChange, onDone }: Props) {
  const name = (id: string) => kg.nodes.find((n) => n.id === id)?.name ?? id;
  if (!annotation) {
    return (
      <div className="panel">
        <h2>4 · Edit graph</h2>
        <p className="hint">Click an entity or a relation in the graph to edit it.</p>
      </div>
    );
  }
  if (annotation.kind === 'node') {
    const n = kg.nodes.find((x) => x.id === annotation.id);
    if (!n) return null;
    return (
      <div className="panel">
        <h2>4 · Edit entity</h2>
        <label>Name<input value={n.name} onChange={(e) => onChange(updateNode(kg, n.id, { name: e.target.value }))} /></label>
        <label>Description<textarea rows={3} value={n.description} onChange={(e) => onChange(updateNode(kg, n.id, { description: e.target.value }))} /></label>
        <label>Note<textarea rows={3} value={n.note} placeholder="Your annotation…" onChange={(e) => onChange(updateNode(kg, n.id, { note: e.target.value }))} /></label>
        <div className="row">
          <button onClick={onDone}>Done</button>
          <button className="danger" onClick={() => { onChange(deleteNode(kg, n.id)); onDone(); }}>Delete entity</button>
        </div>
      </div>
    );
  }
  const e = kg.edges.find((x) => x.id === annotation.id);
  if (!e) return null;
  return (
    <div className="panel">
      <h2>4 · Edit relation</h2>
      <div className="pair">
        <span className="pill primary">{name(e.source)}</span>
        <span className="muted">→</span>
        <span className="pill secondary">{name(e.target)}</span>
      </div>
      <label>
        Relation class
        <select value={e.relationClass} onChange={(ev) => onChange(updateEdge(kg, e.id, { relationClass: ev.target.value as RelationClass }))}>
          {RELATION_CLASSES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Prompt<textarea rows={3} value={e.prompt} onChange={(ev) => onChange(updateEdge(kg, e.id, { prompt: ev.target.value }))} /></label>
      <label>Note<textarea rows={2} value={e.note} placeholder="Your annotation…" onChange={(ev) => onChange(updateEdge(kg, e.id, { note: ev.target.value }))} /></label>
      <div className="row">
        <button onClick={onDone}>Done</button>
        <button onClick={() => onChange(reverseEdge(kg, e.id))}>Reverse direction</button>
        <button className="danger" onClick={() => { onChange(deleteEdge(kg, e.id)); onDone(); }}>Delete relation</button>
      </div>
    </div>
  );
}
