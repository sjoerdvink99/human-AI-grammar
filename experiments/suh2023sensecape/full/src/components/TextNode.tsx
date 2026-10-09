/** Textual node: user node (1), explanation (3, 11), subtopic term (5, 15), extracted passage (10), topic seed. */
import { useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { TextNode as TextNodeT } from '../types';
import { useCanvasId } from '../canvasContext';
import { commitNodeText, fulfil, retryDive, TEXT_WIDTH } from '../actions';
import { NodeToolbarActions } from './NodeToolbarActions';
import { ErrorBox, PortalBadge, Spinner } from './common';

const ORIGIN_LABEL: Record<string, string> = {
  user: 'Node',
  extracted: 'Extracted',
  explanation: 'Explanation',
  subtopic: 'Subtopic',
  topic: 'Topic',
  pending: 'Subtopics',
};

export function TextNode({ id, data, selected }: NodeProps<TextNodeT>) {
  const cid = useCanvasId();
  const [draft, setDraft] = useState(data.text);
  const loading = data.status === 'loading';
  const isPortal = !!data.portalTo;

  const retry = () => (data.gen ? void fulfil(cid, id) : void retryDive(cid, id));

  return (
    <div
      className={`node text-node origin-${data.origin} ${isPortal ? 'portal' : ''} ${selected ? 'selected' : ''}`}
      style={{ width: TEXT_WIDTH[data.origin] ?? 240 }}
    >
      <Handle type="target" position={Position.Top} />
      {!data.editing && !loading && data.status !== 'error' && <NodeToolbarActions nodeId={id} isPortal={isPortal} />}
      <div className="node-header">
        <span className="node-kind">{ORIGIN_LABEL[data.origin] ?? 'Node'}</span>
        {data.gen && data.status === 'done' && (
          <button className="icon-btn nodrag" title="Regenerate" onClick={() => void fulfil(cid, id)}>
            ↻
          </button>
        )}
      </div>
      {data.editing ? (
        <textarea
          className="nodrag node-input"
          autoFocus
          placeholder="Topic, statement, or question…  (Enter to add)"
          value={draft}
          rows={3}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitNodeText(cid, id, draft);
            }
            if (e.key === 'Escape') commitNodeText(cid, id, draft);
          }}
          onBlur={() => commitNodeText(cid, id, draft)}
        />
      ) : loading ? (
        <div className="node-body">
          <Spinner label={data.origin === 'pending' ? 'Finding subtopics…' : 'Generating…'} />
        </div>
      ) : data.status === 'error' ? (
        <ErrorBox error={data.error} onRetry={retry} />
      ) : (
        <div className={`node-body ${data.origin === 'explanation' ? 'scroll nowheel text-selectable nodrag' : ''}`}>
          {data.text.split(/\n\s*\n/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
      <PortalBadge portalTo={data.portalTo} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
