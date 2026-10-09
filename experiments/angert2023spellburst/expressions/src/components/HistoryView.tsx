// The main view: `history: artifact graph` as a node-link diagram. Human `select` happens here (P2, P8, P10–P15).
import { useEffect, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  useNodesState,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { History, HistoryNode } from '../types';
import { NODE_W, nodeRendering } from '../history';

export interface PendingJob {
  id: string;
  label: string;
  parents: string[];
  startedAt: number;
}

const KIND_LABEL: Record<string, string> = {
  source: 'source',
  modify: 'modified',
  semantic: 'semantic',
  duplicate: 'duplicate',
  merge: 'merged',
  extract: 'extracted',
  'comparison-modify': 'modified',
};

type SketchData = { node: HistoryNode };
type PendingData = { job: PendingJob };

function SketchNode({ data, selected }: NodeProps<Node<SketchData>>) {
  const n = data.node;
  const r = nodeRendering(n);
  return (
    <div className={`sketch-node kind-${n.kind} ${selected ? 'selected' : ''}`} style={{ width: NODE_W }}>
      <Handle type="target" position={Position.Left} />
      <div className="sketch-node-head">
        <span className={`badge badge-${n.kind}`}>{KIND_LABEL[n.kind]}</span>
        <span className="sketch-node-title" title={n.title}>{n.title}</span>
        {n.versions.length > 1 && <span className="versions" title="versions">v{n.current + 1}/{n.versions.length}</span>}
      </div>
      <div className="thumb">
        {r.image ? <img src={r.image} alt={n.title} draggable={false} /> : <div className="thumb-empty">no rendering</div>}
        {r.error && <div className="thumb-error" title={r.error}>⚠ error</div>}
        {n.semanticMap && <div className="thumb-sliders" title="semantic sliders">⇋ {n.semanticMap.length}</div>}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function PendingNode({ data }: NodeProps<Node<PendingData>>) {
  return (
    <div className="sketch-node pending" style={{ width: NODE_W }}>
      <Handle type="target" position={Position.Left} />
      <div className="sketch-node-head">
        <span className="spinner" /> <span className="sketch-node-title">{data.job.label}</span>
      </div>
      <div className="thumb">
        <div className="thumb-empty">generating…</div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { sketch: SketchNode, pending: PendingNode };

interface Props {
  history: History;
  pending: PendingJob[];
  selectedIds: string[];
  selectedEdgeId: string | null;
  onSelectNode: (id: string, additive: boolean) => void;
  onSelectEdge: (id: string) => void;
  onClear: () => void;
  onMove: (id: string, pos: { x: number; y: number }) => void;
}

export default function HistoryView({ history, pending, selectedIds, selectedEdgeId, onSelectNode, onSelectEdge, onClear, onMove }: Props) {
  const derived = useMemo<Node[]>(() => {
    const nodes: Node[] = history.nodes.map((n) => ({
      id: n.id,
      type: 'sketch',
      position: n.position,
      data: { node: n },
      selected: selectedIds.includes(n.id),
    }));
    pending.forEach((j, i) => {
      const ps = j.parents.map((p) => history.nodes.find((n) => n.id === p)).filter(Boolean) as HistoryNode[];
      const x = ps.length ? Math.max(...ps.map((p) => p.position.x)) + 320 : -320;
      const y = ps.length ? ps.reduce((s, p) => s + p.position.y, 0) / ps.length - 160 - i * 40 : i * 300;
      nodes.push({ id: j.id, type: 'pending', position: { x, y }, data: { job: j }, draggable: false, selectable: false });
    });
    return nodes;
  }, [history.nodes, pending, selectedIds]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(derived);
  useEffect(() => setNodes(derived), [derived, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const es: Edge[] = history.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label ? `${e.operation}: ${e.label.length > 28 ? e.label.slice(0, 28) + '…' : e.label}` : e.operation,
      selected: e.id === selectedEdgeId,
      className: `op-${e.operation} ${e.id === selectedEdgeId ? 'edge-selected' : ''}`,
      markerEnd: { type: MarkerType.ArrowClosed },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 4,
      interactionWidth: 24,
    }));
    pending.forEach((j) =>
      j.parents.forEach((p) => es.push({ id: `${j.id}-${p}`, source: p, target: j.id, animated: true, className: 'op-pending' })),
    );
    return es;
  }, [history.edges, pending, selectedEdgeId]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(e, n) => n.type === 'sketch' && onSelectNode(n.id, e.shiftKey || e.metaKey || e.ctrlKey)}
      onEdgeClick={(_e, ed) => {
        if (history.edges.some((x) => x.id === ed.id)) onSelectEdge(ed.id);
      }}
      onPaneClick={onClear}
      onNodeDragStop={(_e, n) => n.type === 'sketch' && onMove(n.id, n.position)}
      elementsSelectable={false}
      nodesConnectable={false}
      fitView
      fitViewOptions={{ maxZoom: 1 }}
      minZoom={0.15}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={24} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={3} nodeColor="#b9b2a3" />
    </ReactFlow>
  );
}
