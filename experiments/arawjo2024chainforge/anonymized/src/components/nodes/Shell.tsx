import { Handle, Position } from '@xyflow/react';
import type { ReactNode } from 'react';
import { useStore } from '../../store';
import { NODE_LABELS } from '../../defaults';
import type { NodeKind } from '../../types';

export function Shell(props: {
  id: string;
  kind: NodeKind;
  label: string;
  children: ReactNode;
  onRun?: () => void;
  runLabel?: string;
  input?: boolean;
  output?: boolean;
  width?: number;
  data: any;
}) {
  const { id, kind, label, children, onRun, runLabel = 'Run', input, output = true, width = 300, data } = props;
  const status = useStore((s) => s.status[id]);
  const updateData = useStore((s) => s.updateData);
  const stale = status?.signature && status.signature !== JSON.stringify(data) && !status.running;
  return (
    <div className={`node node-${kind}`} style={{ width }}>
      {input && <Handle type="target" position={Position.Left} id="in" className="handle" />}
      <div className="node-header">
        <span className="kind">{NODE_LABELS[kind]}</span>
        <input className="nodrag title" value={label} onChange={(e) => updateData(id, { label: e.target.value })} />
        {onRun && (
          <button className="nodrag run" disabled={status?.running} onClick={onRun} title={runLabel}>
            {status?.running ? '…' : `▶ ${runLabel}`}
          </button>
        )}
      </div>
      {status?.running && status.total > 0 && (
        <div className="progress">
          <div style={{ width: `${(100 * status.done) / status.total}%` }} />
          <span>
            {status.done}/{status.total}
          </span>
        </div>
      )}
      {stale && <div className="stale">Edited since last run — run again to update.</div>}
      {status?.error && <div className="error">{status.error}</div>}
      <div className="node-body">{children}</div>
      {output && <Handle type="source" position={Position.Right} id="out" className="handle" />}
    </div>
  );
}
