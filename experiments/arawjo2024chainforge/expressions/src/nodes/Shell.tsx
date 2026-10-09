import { Handle, Position, useReactFlow, useUpdateNodeInternals } from '@xyflow/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { NODE_TITLES, useStore, type NodeType } from '../store';
import { runNode } from '../engine/run';

export const NODE_COLORS: Record<NodeType, string> = {
  textFields: '#5b8def',
  table: '#5b8def',
  prompt: '#8a5cf6',
  chatTurn: '#8a5cf6',
  simpleEval: '#e07b39',
  groundTruth: '#e07b39',
  codeEval: '#e07b39',
  llmScorer: '#d14f8a',
  llmExtractor: '#d14f8a',
  vis: '#2c9f74',
  inspector: '#2c9f74',
};

export interface VarHandle {
  id: string;
  label: string;
}

export function Shell({
  id,
  type,
  children,
  runnable,
  inputs = [],
  outputs = [],
  extraButtons,
  width = 340,
}: {
  id: string;
  type: NodeType;
  children: ReactNode;
  runnable?: boolean;
  inputs?: VarHandle[];
  outputs?: VarHandle[];
  extraButtons?: ReactNode;
  width?: number;
}) {
  const status = useStore((s) => s.status[id]);
  const { deleteElements } = useReactFlow();
  const updateInternals = useUpdateNodeInternals();
  const handleKey = inputs.map((h) => h.id).join('|') + '#' + outputs.map((h) => h.id).join('|');
  useEffect(() => updateInternals(id), [handleKey, id, updateInternals]);

  return (
    <div className={`node node-${type}`} style={{ width, borderTopColor: NODE_COLORS[type] }}>
      <div className="node-header">
        <span className="node-title" style={{ color: NODE_COLORS[type] }}>
          {NODE_TITLES[type]}
        </span>
        <span className="node-actions nodrag">
          {extraButtons}
          {runnable && (
            <button
              className="run-btn"
              title="Run this node and everything upstream of it"
              disabled={status?.state === 'running'}
              onClick={() => runNode(id)}
            >
              ▶ Run
            </button>
          )}
          <button className="icon-btn" title="Delete node" onClick={() => deleteElements({ nodes: [{ id }] })}>
            ✕
          </button>
        </span>
      </div>
      {status?.state === 'running' && (
        <div className="progress" title={`${status.done}/${status.total}`}>
          <div className="progress-bar" style={{ width: `${(100 * status.done) / Math.max(1, status.total)}%` }} />
          <span>
            {status.done}/{status.total}
          </span>
        </div>
      )}
      {status?.state === 'error' && <div className="error-msg">{status.message}</div>}
      <div className="handles-in">
        {inputs.map((h) => (
          <div className="handle-row" key={h.id}>
            <Handle type="target" position={Position.Left} id={h.id} className="handle" />
            <span className="handle-label">{h.label}</span>
          </div>
        ))}
      </div>
      <div className="node-body">{children}</div>
      <div className="handles-out">
        {outputs.map((h) => (
          <div className="handle-row out" key={h.id}>
            <span className="handle-label">{h.label}</span>
            <Handle type="source" position={Position.Right} id={h.id} className="handle" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Typed hook to read and patch a node's data. */
export function useNodeData<T>(id: string): [T, (patch: Partial<T>) => void] {
  const live = useStore((s) => s.nodes.find((n) => n.id === id)?.data) as T | undefined;
  // keep the last data while a removed node unmounts (e.g. when a whole flow is replaced)
  const last = useRef<T>();
  if (live) last.current = live;
  const update = useStore((s) => s.updateData);
  return [(live ?? last.current) as T, (patch) => update(id, patch as never)];
}
