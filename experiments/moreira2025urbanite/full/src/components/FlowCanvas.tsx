// Main dataflow view (artifact graph). Direct manipulation: drag, connect, delete, select.
import { useEffect, useMemo } from 'react';
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeChange,
  type EdgeChange,
  useReactFlow,
} from '@xyflow/react';
import { NODE_TYPE_LABEL, type Dataflow, type ExecutionResult, type NodeType } from '../types';

export const TYPE_COLOR: Record<NodeType, string> = {
  data_loading: '#2563eb',
  data_transformation: '#0891b2',
  computation: '#7c3aed',
  vis_vega: '#db2777',
  vis_map: '#ea580c',
};

type DFNodeData = {
  type: NodeType;
  label: string;
  subtask: string;
  hasLogic: boolean;
  status: 'idle' | 'ok' | 'error' | 'running';
  rows?: number;
  busy?: string;
  proposed?: string;
};

function DataflowNode({ data, selected }: NodeProps<Node<DFNodeData>>) {
  return (
    <div className={`df-node ${selected ? 'selected' : ''}`} style={{ borderColor: TYPE_COLOR[data.type] }}>
      <Handle type="target" position={Position.Left} />
      <div className="df-node-head" style={{ background: TYPE_COLOR[data.type] }}>
        <span>{NODE_TYPE_LABEL[data.type]}</span>
        <span className={`status-dot ${data.status}`} title={data.status} />
      </div>
      <div className="df-node-title">{data.label}</div>
      <div className="df-node-subtask">{data.subtask || <i className="muted">no subtask yet</i>}</div>
      {data.proposed && <div className="df-node-proposed">proposed: {data.proposed}</div>}
      <div className="df-node-foot">
        {!data.hasLogic && <span className="pill warn">no code</span>}
        {data.rows !== undefined && <span className="pill">{data.rows} rows</span>}
        {data.busy && <span className="pill busy">{data.busy}</span>}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { dataflow: DataflowNode };

/** Re-fit the view when the set of nodes changes (new flow, restore, added node). */
function AutoFit({ signature }: { signature: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 300, maxZoom: 1.1 }), 50);
    return () => clearTimeout(t);
  }, [signature, fitView]);
  return null;
}

export function FlowCanvas(props: {
  dataflow: Dataflow;
  results: Record<string, ExecutionResult>;
  running: Record<string, boolean>;
  busy: Record<string, string>;
  selectedNodeId: string | null;
  proposedSubtasks?: Record<string, string> | null;
  onSelect: (id: string | null) => void;
  onConnect: (s: string, t: string) => void;
  onMove: (id: string, p: { x: number; y: number }) => void;
  onDeleteNodes: (ids: string[]) => void;
  onDeleteEdges: (ids: string[]) => void;
}) {
  const { dataflow, results, running, busy, selectedNodeId } = props;
  const nodes: Node<DFNodeData>[] = useMemo(
    () =>
      dataflow.nodes.map((n) => ({
        id: n.id,
        type: 'dataflow',
        position: n.position,
        selected: n.id === selectedNodeId,
        data: {
          type: n.type,
          label: `${n.id} · ${n.label}`,
          subtask: n.subtask,
          hasLogic: !!n.logic.trim(),
          status: running[n.id] ? 'running' : results[n.id] ? (results[n.id].ok ? 'ok' : 'error') : 'idle',
          rows: results[n.id]?.output?.total_rows,
          busy: busy[`logic:${n.id}`] || busy[`subtask:${n.id}`],
          proposed: props.proposedSubtasks?.[n.id] !== n.subtask ? props.proposedSubtasks?.[n.id] : undefined,
        },
      })),
    [dataflow.nodes, results, running, busy, selectedNodeId, props.proposedSubtasks],
  );
  const edges: Edge[] = useMemo(
    () => dataflow.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, animated: !!running[e.target] })),
    [dataflow.edges, running],
  );

  function onNodesChange(changeset: Iterable<NodeChange<Node<DFNodeData>>>) {
    const removed: string[] = [];
    for (const c of changeset) {
      if (c.type === 'position' && c.position) props.onMove(c.id, c.position);
      if (c.type === 'remove') removed.push(c.id);
    }
    if (removed.length) props.onDeleteNodes(removed);
  }
  function onEdgesChange(changeset: Iterable<EdgeChange>) {
    const removed = [...changeset].filter((c) => c.type === 'remove').map((c) => (c as { id: string }).id);
    if (removed.length) props.onDeleteEdges(removed);
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={(c) => c.source && c.target && props.onConnect(c.source, c.target)}
      onNodeClick={(_, n) => props.onSelect(n.id)}
      onPaneClick={() => props.onSelect(null)}
      fitView
      deleteKeyCode={['Delete', 'Backspace']}
      proOptions={{ hideAttribution: true }}
    >
      <AutoFit signature={dataflow.nodes.map((n) => n.id).join(',')} />
      <Background gap={20} />
      <Controls />
      <MiniMap pannable zoomable nodeColor={(n) => TYPE_COLOR[(n.data as DFNodeData).type]} />
    </ReactFlow>
  );
}
