/** questions_1* (process 4): 25 exploratory questions in one node. */
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { QuestionsNode as QuestionsNodeT } from '../types';
import { useCanvasId } from '../canvasContext';
import { fulfil } from '../actions';
import { NodeToolbarActions } from './NodeToolbarActions';
import { ErrorBox, PortalBadge, Spinner } from './common';

export function QuestionsNode({ id, data, selected }: NodeProps<QuestionsNodeT>) {
  const cid = useCanvasId();
  return (
    <div className={`node questions-node ${data.portalTo ? 'portal' : ''} ${selected ? 'selected' : ''}`}>
      <Handle type="target" position={Position.Top} />
      {data.status === 'done' && <NodeToolbarActions nodeId={id} isPortal={!!data.portalTo} />}
      <div className="node-header">
        <span className="node-kind">Questions</span>
        {data.status === 'done' && (
          <button className="icon-btn nodrag" title="Regenerate" onClick={() => void fulfil(cid, id)}>
            ↻
          </button>
        )}
      </div>
      {data.status === 'loading' ? (
        <div className="node-body">
          <Spinner label="Generating 25 questions…" />
        </div>
      ) : data.status === 'error' ? (
        <ErrorBox error={data.error} onRetry={() => void fulfil(cid, id)} />
      ) : (
        <ol className="questions scroll nowheel nodrag text-selectable">
          {data.questions.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ol>
      )}
      <PortalBadge portalTo={data.portalTo} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
