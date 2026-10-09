// Process 1, [human select]: review the proposed graph (candidate_flow) and accept nodes (accepted_nodes).
import { useEffect, useMemo, useState } from 'react';
import { ReactFlow, Background, Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { layoutDataflow } from '../graph';
import { NODE_TYPE_LABEL, type CandidateFlow, type NodeType } from '../types';
import { TYPE_COLOR } from './FlowCanvas';

type CData = { type: NodeType; label: string; subtask: string; accepted: boolean; toggle: () => void };

function CandidateNode({ data }: NodeProps<Node<CData>>) {
  return (
    <div className={`df-node candidate ${data.accepted ? '' : 'rejected'}`} style={{ borderColor: TYPE_COLOR[data.type] }} onClick={data.toggle}>
      <Handle type="target" position={Position.Left} />
      <div className="df-node-head" style={{ background: TYPE_COLOR[data.type] }}>
        <span>{NODE_TYPE_LABEL[data.type]}</span>
        <input type="checkbox" checked={data.accepted} onChange={data.toggle} onClick={(e) => e.stopPropagation()} />
      </div>
      <div className="df-node-title">{data.label}</div>
      <div className="df-node-subtask full">{data.subtask}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { candidate: CandidateNode };

export function CandidateFlowPanel({
  candidate,
  replacing,
  busy,
  onAccept,
  onDiscard,
}: {
  candidate: CandidateFlow;
  replacing: boolean;
  busy?: string;
  onAccept: (keys: string[]) => void;
  onDiscard: () => void;
}) {
  const [accepted, setAccepted] = useState<Set<string>>(new Set(candidate.nodes.map((n) => n.key)));
  useEffect(() => {
    setAccepted(new Set(candidate.nodes.map((n) => n.key)));
  }, [candidate]);
  const toggle = (k: string) =>
    setAccepted((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  const positions = useMemo(() => {
    const flow = layoutDataflow({
      nodes: candidate.nodes.map((n) => ({ id: n.key, type: n.type, label: n.label, subtask: n.subtask, logic: '', position: { x: 0, y: 0 } })),
      edges: candidate.edges.map((e) => ({ id: `${e.from}-${e.to}`, source: e.from, target: e.to })),
    });
    return Object.fromEntries(flow.nodes.map((n) => [n.id, n.position]));
  }, [candidate]);

  const nodes: Node<CData>[] = candidate.nodes.map((n) => ({
    id: n.key,
    type: 'candidate',
    position: { x: positions[n.key].x, y: positions[n.key].y * 1.2 },
    data: { type: n.type, label: n.label, subtask: n.subtask, accepted: accepted.has(n.key), toggle: () => toggle(n.key) },
  }));
  const edges = candidate.edges.map((e) => ({
    id: `${e.from}-${e.to}`,
    source: e.from,
    target: e.to,
    style: { opacity: accepted.has(e.from) && accepted.has(e.to) ? 1 : 0.25 },
  }));

  return (
    <div className="overlay">
      <div className="overlay-head">
        <b>Proposed dataflow</b> — click nodes to include or exclude them ({accepted.size}/{candidate.nodes.length} selected)
        {replacing && <span className="pill warn">accepting replaces the current dataflow (it stays in the history)</span>}
        <span className="spacer" />
        <button onClick={onDiscard}>Discard</button>
        <button className="primary" disabled={!accepted.size || !!busy} onClick={() => onAccept([...accepted])}>
          {busy ?? `Accept ${accepted.size} node${accepted.size === 1 ? '' : 's'}`}
        </button>
      </div>
      <div className="overlay-body">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView nodesDraggable={false} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
          <Background gap={20} />
        </ReactFlow>
      </div>
    </div>
  );
}
