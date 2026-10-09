import { Handle, Position, useReactFlow } from '@xyflow/react';
import type { ReactNode } from 'react';
import { useStore } from '../store';
import type { ComponentType, RunState } from '../types';

export function NodeShell(props: {
  id: string;
  type: ComponentType;
  label: string;
  run: RunState;
  input?: boolean;
  output?: boolean;
  outputCount?: number | null;
  width?: number;
  stale?: boolean;
  children: ReactNode;
}) {
  const { deleteElements } = useReactFlow();
  const updateData = useStore((s) => s.updateData);
  const { run } = props;
  return (
    <div className={`pnode pnode-${props.type}`} style={{ width: props.width ?? 380 }}>
      {props.input && <Handle type="target" position={Position.Left} className="port" />}
      <div className="pnode-header">
        <input
          className="pnode-title nodrag"
          value={props.label}
          onChange={(e) => updateData(props.id, { label: e.target.value })}
          aria-label="component name"
        />
        <button className="icon nodrag" title="Remove component" onClick={() => deleteElements({ nodes: [{ id: props.id }] })}>×</button>
      </div>
      <div className="pnode-body">
        {props.children}
        {run.status === 'running' && (
          <div className="run running">
            <div className="bar"><div style={{ width: `${Math.round((run.progress ?? 0) * 100)}%` }} /></div>
            <span>{run.message}</span>
          </div>
        )}
        {run.status === 'error' && <div className="run error">⚠ {run.error}</div>}
        {props.stale && run.status !== 'running' && <div className="run stale">Input changed — run again to include new documents.</div>}
      </div>
      {props.output && (
        <>
          <Handle type="source" position={Position.Right} className="port" />
          {props.outputCount != null && <div className="out-count" title="documents passed on">{props.outputCount} →</div>}
        </>
      )}
    </div>
  );
}
