// r19 — artifact graph: the story composed from annotations (process 4), modified by the human
// (process 5): drag nodes, connect them, relabel nodes and edges, delete with Backspace.
import { useState } from 'react';
import {
  ReactFlow, Background, Controls, MarkerType, applyEdgeChanges, applyNodeChanges,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { StoryGraph as Graph } from '../../../shared/types';

interface Props {
  graph: Graph;
  version: number;
  /** commit=false for in-progress edits (dragging, typing); commit=true creates a new version. */
  onChange: (g: Graph, commit?: boolean) => void;
  onUndo: (() => void) | null;
}

export default function StoryGraph({ graph, version, onChange, onUndo }: Props) {
  const [selected, setSelected] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null);

  const nodes: Node[] = graph.nodes.map((n) => ({
    id: n.id, position: { x: n.x, y: n.y }, data: { label: n.label },
    selected: selected?.kind === 'node' && selected.id === n.id,
    style: { width: 200, fontSize: 12, textAlign: 'left' },
  }));
  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id, source: e.source, target: e.target, label: e.label || undefined,
    markerEnd: { type: MarkerType.ArrowClosed }, selected: selected?.kind === 'edge' && selected.id === e.id,
  }));

  const onNodesChange = (changes: NodeChange[]) => {
    const meaningful = changes.filter((c) => c.type === 'position' || c.type === 'remove');
    if (!meaningful.length) return;
    const next = applyNodeChanges(meaningful, nodes);
    const ids = new Set(next.map((n) => n.id));
    // Only commit a new version when a drag ends or a node is removed.
    const commit = meaningful.some((c) => c.type === 'remove' || (c.type === 'position' && !c.dragging));
    const g: Graph = {
      nodes: graph.nodes.filter((n) => ids.has(n.id)).map((n) => {
        const m = next.find((k) => k.id === n.id)!;
        return { ...n, x: m.position.x, y: m.position.y };
      }),
      edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    };
    onChange(g, commit);
  };
  const onEdgesChange = (changes: EdgeChange[]) => {
    const removes = changes.filter((c) => c.type === 'remove');
    if (!removes.length) return;
    const keep = new Set(applyEdgeChanges(removes, edges).map((e) => e.id));
    onChange({ ...graph, edges: graph.edges.filter((e) => keep.has(e.id)) });
  };
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    if (graph.edges.some((e) => e.source === c.source && e.target === c.target)) return;
    onChange({ ...graph, edges: [...graph.edges, { id: `e${Date.now().toString(36)}`, source: c.source, target: c.target, label: '' }] });
  };

  const selNode = selected?.kind === 'node' ? graph.nodes.find((n) => n.id === selected.id) : undefined;
  const selEdge = selected?.kind === 'edge' ? graph.edges.find((e) => e.id === selected.id) : undefined;

  return (
    <div className="story">
      <div className="story-toolbar">
        <span className="muted">r19 v{version} · {graph.nodes.length} nodes · {graph.edges.length} links</span>
        <span className="muted">Drag from a node's handle to link it · Backspace deletes</span>
        <button disabled={!onUndo} onClick={() => onUndo?.()}>Undo</button>
      </div>
      <div className="story-body">
        <div className="story-canvas">
          {graph.nodes.length === 0 ? (
            <p className="empty">Tick annotations in the list and press “Add to story” to compose a story graph.</p>
          ) : (
            <ReactFlow
              nodes={nodes} edges={edges} fitView
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
              onNodeClick={(_, n) => setSelected({ kind: 'node', id: n.id })}
              onEdgeClick={(_, e) => setSelected({ kind: 'edge', id: e.id })}
              onPaneClick={() => setSelected(null)}
            >
              <Background />
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
        </div>
        {(selNode || selEdge) && (
          <div className="story-inspector">
            {selNode && (
              <>
                <label>Node text</label>
                <textarea
                  rows={5} value={selNode.label}
                  onChange={(e) => onChange({ ...graph, nodes: graph.nodes.map((n) => (n.id === selNode.id ? { ...n, label: e.target.value } : n)) }, false)}
                  onBlur={() => onChange(graph, true)}
                />
                <button onClick={() => { onChange({ nodes: graph.nodes.filter((n) => n.id !== selNode.id), edges: graph.edges.filter((e) => e.source !== selNode.id && e.target !== selNode.id) }); setSelected(null); }}>Remove node</button>
              </>
            )}
            {selEdge && (
              <>
                <label>Link label</label>
                <input
                  value={selEdge.label} placeholder="e.g. then, because, in contrast"
                  onChange={(e) => onChange({ ...graph, edges: graph.edges.map((k) => (k.id === selEdge.id ? { ...k, label: e.target.value } : k)) }, false)}
                  onBlur={() => onChange(graph, true)}
                />
                <button onClick={() => { onChange({ ...graph, edges: graph.edges.filter((k) => k.id !== selEdge.id) }); setSelected(null); }}>Remove link</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
