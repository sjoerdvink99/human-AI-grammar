// Node-link view for dataflow, candidate_flow and manual_dataflow (artifact graph).
import { useEffect, useMemo } from 'react';
import {
  Background, Controls, Handle, Position, ReactFlow, MarkerType, useNodesState,
  type Connection, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import type { Dataflow, FlowNode } from '../../shared/types';
import type { NodeResult } from '../api';

type NodeData = {
  node: FlowNode;
  selected: boolean;
  status?: NodeResult;
  accepted?: boolean;
  onToggle?: (id: string) => void;
};

function FlowNodeView({ data }: NodeProps<Node<NodeData>>) {
  const { node, status, accepted, onToggle } = data;
  const cls = ['fnode', node.kind, data.selected ? 'sel' : '', accepted === false ? 'rejected' : ''].join(' ');
  return (
    <div className={cls}>
      <Handle type="target" position={Position.Left} />
      <div className="fnode-head">
        {onToggle && (
          <input
            type="checkbox"
            title="Accept this node"
            checked={accepted}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onToggle(node.id)}
          />
        )}
        <span className="fnode-kind">{node.kind === 'source' ? '▤' : 'ƒ'}</span>
        <span className="fnode-title">{node.kind === 'source' ? node.dataset || node.title : node.title}</span>
      </div>
      <div className="fnode-sub">{node.kind === 'source' ? 'dataset' : node.subtask || <em>no description</em>}</div>
      <div className="fnode-badges">
        {node.kind === 'transform' && <span className={node.code ? 'b ok' : 'b'}>{node.code ? 'code' : 'no code'}</span>}
        {status && (
          <span className={status.ok ? 'b ok' : 'b err'} title={status.error}>
            {status.ok ? `${status.table?.rows.length} rows` : 'error'}
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { flow: FlowNodeView };

export function FlowCanvas(props: {
  flow: Dataflow;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  results?: Record<string, NodeResult>;
  accepted?: Set<string>;
  onToggle?: (id: string) => void;
  onConnect?: (c: { source: string; target: string }) => void;
  onDeleteEdge?: (e: { source: string; target: string }) => void;
  onMove?: (id: string, pos: { x: number; y: number }) => void;
}) {
  const { flow, selectedId, results, accepted, onToggle } = props;
  const nodes: Node<NodeData>[] = useMemo(
    () =>
      flow.nodes.map((n, i) => ({
        id: n.id,
        type: 'flow',
        position: n.position ?? { x: (i % 4) * 240, y: Math.floor(i / 4) * 130 },
        data: { node: n, selected: n.id === selectedId, status: results?.[n.id], accepted: accepted ? accepted.has(n.id) : undefined, onToggle },
      })),
    [flow, selectedId, results, accepted, onToggle],
  );
  const edges: Edge[] = useMemo(
    () =>
      flow.edges.map((e, i) => ({
        id: `${e.source}->${e.target}-${i}`,
        source: e.source,
        target: e.target,
        markerEnd: { type: MarkerType.ArrowClosed },
        style: accepted && (!accepted.has(e.source) || !accepted.has(e.target)) ? { opacity: 0.25 } : undefined,
      })),
    [flow, accepted],
  );
  // Local copy so React Flow can store measurements and drag positions; synced from props.
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(nodes);
  useEffect(() => {
    setRfNodes((prev) => nodes.map((n) => {
      const old = prev.find((p) => p.id === n.id);
      return old ? { ...n, measured: old.measured } : n;
    }));
  }, [nodes, setRfNodes]);
  return (
    <ReactFlow
      nodes={rfNodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onNodeDragStop={(_e, n) => props.onMove?.(n.id, n.position)}
      onNodeClick={(_e, n) => props.onSelect?.(n.id)}
      onPaneClick={() => props.onSelect?.(null)}
      onConnect={(c: Connection) => c.source && c.target && props.onConnect?.({ source: c.source, target: c.target })}
      onEdgesDelete={(es) => es.forEach((e) => props.onDeleteEdge?.({ source: e.source, target: e.target }))}
      nodesConnectable={!!props.onConnect}
      edgesFocusable={!!props.onDeleteEdge}
      deleteKeyCode={props.onDeleteEdge ? ['Backspace', 'Delete'] : null}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={20} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
