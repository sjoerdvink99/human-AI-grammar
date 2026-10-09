/**
 * Response node: response_1 and its follow-ups (processes 2, 6), shown at a
 * semantic level chosen by zoom (8) or manually (9), with text extraction (10).
 */
import { useRef, useState } from 'react';
import { Handle, Position, useStore as useFlowStore, type NodeProps } from '@xyflow/react';
import type { ManualSemanticLevel, ResponseNode as ResponseNodeT, Turn } from '../types';
import { useStore } from '../store';
import { useCanvasId } from '../canvasContext';
import { extractText, generateTurn, runAbstractions, runFollowup } from '../actions';
import { displayedText, effectiveLevel, LEVEL_LABELS } from '../semantic';
import { NodeToolbarActions } from './NodeToolbarActions';
import { ErrorBox, PortalBadge, Spinner } from './common';

export const EXTRACT_MIME = 'application/x-systemx-extract';
const LEVELS: ManualSemanticLevel[] = ['auto', 'full', 'lines', 'summary', 'keywords'];

export function ResponseNode({ id, data, selected }: NodeProps<ResponseNodeT>) {
  const cid = useCanvasId();
  const update = useStore((s) => s.updateNodeData);
  // zoom_level_1 (instruction numeric)
  const zoom = useFlowStore((s) => s.transform[2]);
  const level = effectiveLevel(data.level, zoom);
  const [followup, setFollowup] = useState('');
  const [span, setSpan] = useState<{ text: string; x: number; y: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const busy = data.turns.some((t) => t.status === 'loading');

  // Process 10 [human select]: text_span_1 from the DOM selection inside this node.
  const onMouseUp = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    const text = sel?.toString() ?? '';
    if (!sel || !text.trim() || !bodyRef.current?.contains(sel.anchorNode)) {
      setSpan(null);
      return;
    }
    const box = bodyRef.current.getBoundingClientRect();
    const scale = box.width / bodyRef.current.offsetWidth || 1;
    setSpan({ text, x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale });
  };

  const onDragStart = (e: React.DragEvent) => {
    const text = window.getSelection()?.toString() ?? '';
    if (!text.trim()) return;
    e.dataTransfer.setData(EXTRACT_MIME, JSON.stringify({ responseId: id, text }));
    e.dataTransfer.setData('text/plain', text);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const send = () => {
    if (!followup.trim() || busy) return;
    void runFollowup(cid, id, followup);
    setFollowup('');
  };

  return (
    <div className={`node response-node ${data.portalTo ? 'portal' : ''} ${selected ? 'selected' : ''}`}>
      <Handle type="target" position={Position.Top} />
      {!busy && <NodeToolbarActions nodeId={id} isPortal={!!data.portalTo} />}
      <div className="node-header">
        <span className="node-kind">Response</span>
        {/* Process 9: manual_semantic_level */}
        <div className="levels nodrag" role="radiogroup" aria-label="Semantic level">
          {LEVELS.map((l) => (
            <button
              key={l}
              role="radio"
              aria-checked={data.level === l}
              className={data.level === l ? 'on' : ''}
              title={l === 'auto' ? `Follow canvas zoom (now: ${LEVEL_LABELS[level]})` : `Show ${LEVEL_LABELS[l]}`}
              onClick={() => update<ResponseNodeT>(cid, id, (d) => ({ ...d, level: l }))}
            >
              {LEVEL_LABELS[l]}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={bodyRef}
        className="response-body nodrag nowheel text-selectable scroll"
        onMouseUp={onMouseUp}
        onDragStart={onDragStart}
      >
        {data.turns.map((t, i) => (
          <TurnView
            key={i}
            turn={t}
            index={i}
            level={level}
            zoom={zoom}
            onRetry={() => void generateTurn(cid, id, i)}
            onRetryAbstractions={() => void runAbstractions(cid, id, i)}
          />
        ))}
        {span && (
          <button
            className="extract-btn"
            style={{ left: Math.min(span.x, 300), top: span.y + 8 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              extractText(cid, id, span.text);
              window.getSelection()?.removeAllRanges();
              setSpan(null);
            }}
            title="Create a node from the selected text (or drag the selection onto the canvas)"
          >
            ⤴ Extract to node
          </button>
        )}
      </div>

      {/* Process 6: followup_prompt_1 */}
      <div className="followup nodrag">
        <input
          placeholder={busy ? 'Waiting for response…' : 'Ask a follow-up…'}
          value={followup}
          disabled={busy}
          onChange={(e) => setFollowup(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button onClick={send} disabled={busy || !followup.trim()}>
          Send
        </button>
      </div>
      <PortalBadge portalTo={data.portalTo} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

function TurnView({
  turn,
  index,
  level,
  zoom,
  onRetry,
  onRetryAbstractions,
}: {
  turn: Turn;
  index: number;
  level: ReturnType<typeof effectiveLevel>;
  zoom: number;
  onRetry: () => void;
  onRetryAbstractions: () => void;
}) {
  const shown = turn.status === 'done' ? displayedText(turn, level) : null;
  // Abstracted levels are enlarged as the canvas zooms out so they stay legible on screen.
  const legible = (px: number) => ({ fontSize: Math.min(px * 3, Math.max(px, px / Math.min(zoom, 1) * 0.8)) });
  return (
    <div className="turn">
      <div className="turn-prompt">
        <span className="who">{index === 0 ? 'Prompt' : 'Follow-up'}</span> {turn.prompt}
        {turn.status === 'done' && (
          <button className="icon-btn" title="Regenerate this response" onClick={onRetry}>
            ↻
          </button>
        )}
      </div>
      {turn.status === 'loading' && <Spinner label="Generating…" />}
      {turn.status === 'error' && <ErrorBox error={turn.error} onRetry={onRetry} />}
      {shown && (
        <div className={`turn-text level-${shown.level}`} draggable={false}>
          {shown.level === 'full' && shown.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          {shown.level === 'lines' && (
            <ul className="line-summaries" style={legible(14)}>
              {shown.paragraphs.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {shown.level === 'summary' && (
            <p className="summary" style={legible(16)}>
              {shown.text}
            </p>
          )}
          {shown.level === 'keywords' && (
            <div className="keywords">
              {shown.keywords.map((k, i) => (
                <span key={i} className="chip" style={legible(18)}>
                  {k}
                </span>
              ))}
            </div>
          )}
          <div className="abstraction-status">
            {turn.abstractionStatus === 'loading' && <Spinner label="Abstracting…" />}
            {turn.abstractionStatus === 'error' && (
              <span>
                Abstractions failed <button onClick={onRetryAbstractions}>Retry</button>
              </span>
            )}
            {shown.fallback && turn.abstractionStatus !== 'loading' && turn.abstractionStatus !== 'error' && (
              <span>(full text — abstractions not available)</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
