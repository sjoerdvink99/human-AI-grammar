import { Handle, NodeToolbar, Position, useNodes, type NodeProps, type Node } from '@xyflow/react';
import { memo, useRef, useState } from 'react';
import { useStore } from '../store';
import { effectiveLevel, textAtLevel } from '../tools';
import type { CNode, Level } from '../types';
import { LEVELS } from '../types';

export type CardData = { node: CNode; canvasId: string };
export type CardNode = Node<CardData, 'card'>;

const KIND_LABEL: Record<CNode['kind'], string> = {
  note: 'Note',
  prompt: 'Question',
  response: 'Answer',
  concept: 'Concept',
  subtopic: 'Subtopic',
  question: 'Question',
  topic: 'Topic',
};
const LEVEL_SHORT: Record<Level, string> = { keywords: 'K', points: 'P', summary: 'S', full: 'F' };
const LEVEL_NAME: Record<Level, string> = { keywords: 'Keywords', points: 'Key points', summary: 'Summary', full: 'Full text' };

function NodeCardImpl({ data, selected }: NodeProps<CardNode>) {
  const { node: n, canvasId } = data;
  const canvas = useStore((s) => s.canvases[canvasId]);
  const thread = useStore((s) => s.threads[n.id]);
  const childTitle = useStore((s) => (n.childCanvasId ? s.canvases[n.childCanvasId]?.title : undefined));
  const st = useStore.getState;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(n.text);
  const [span, setSpan] = useState('');
  const [showThread, setShowThread] = useState(false);
  const [followDraft, setFollowDraft] = useState('');
  const textRef = useRef<HTMLDivElement>(null);
  // the action toolbar applies to one selected node (r3/r6/r9/r12); hide it during box selection (P21)
  const multi = useNodes().filter((x) => x.selected).length > 1;

  const pending = n.status === 'pending';
  const failed = n.status === 'error';
  const isAnswer = n.kind === 'response' && n.origin === 'answer';
  const level: Level = isAnswer && n.levels ? effectiveLevel(n, canvas) : 'full';
  const shown = textAtLevel(n, level); // r23

  // P10: highlight a span (r25) inside an answer
  const onMouseUp = () => {
    if (n.kind !== 'response' || editing) return;
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text && textRef.current && sel && textRef.current.contains(sel.anchorNode)) setSpan(text);
    else setSpan('');
  };

  const commitEdit = () => {
    setEditing(false);
    if (draft.trim() && draft !== n.text) st().editNode(n.id, draft.trim()); // P13
  };

  const canGenerateFrom = !pending && !failed && !editing && n.text.trim().length > 0;

  return (
    <div className={`card kind-${n.kind} ${selected ? 'selected' : ''} ${pending ? 'pending' : ''}`}>
      <Handle type="target" position={Position.Top} />
      <NodeToolbar isVisible={selected && !multi && canGenerateFrom}position={Position.Top} className="toolbar">
        {n.kind !== 'response' && <button onClick={() => st().ask(n.id)} title="Ask the model (P2)">Ask</button>}
        <button onClick={() => st().elaborate(n.id)} title="Elaborate (P3)">Elaborate</button>
        <button onClick={() => st().subtopics(n.id)} title="Generate subtopics (P4)">Subtopics</button>
        <button onClick={() => st().questions(n.id)} title="Generate follow-up questions (P5)">Questions</button>
        <button onClick={() => st().diveIn(n.id)} title="Open this as its own canvas (P15)">Dive in ↘</button>
        {n.kind === 'concept' && (
          <span className="toolbar-group">
            <button onClick={() => st().conceptAction(n.id, 'explain')} title="P11">Explain</button>
            <button onClick={() => st().conceptAction(n.id, 'example')} title="P11">Example</button>
            <button onClick={() => st().conceptAction(n.id, 'importance')} title="P11">Why it matters</button>
          </span>
        )}
      </NodeToolbar>

      <div className="card-head">
        <span className="badge">{KIND_LABEL[n.kind]}</span>
        {isAnswer && n.levels && (
          <span className="levels nodrag" title="Detail level for this node (P9)">
            {LEVELS.map((l) => (
              <button
                key={l}
                className={level === l ? 'on' : ''}
                title={LEVEL_NAME[l] + (n.levelOverride === l ? ' (pinned — click to follow slider)' : '')}
                onClick={() => st().setLevelOverride(n.id, n.levelOverride === l ? null : l)}
              >
                {LEVEL_SHORT[l]}
                {n.levelOverride === l ? '•' : ''}
              </button>
            ))}
          </span>
        )}
        {isAnswer && n.levelsStatus === 'pending' && <span className="muted small">summarizing…</span>}
        {isAnswer && n.levelsStatus === 'error' && (
          <button className="link small nodrag" onClick={() => st().computeLevels(canvasId, n.id)}>
            retry levels
          </button>
        )}
      </div>

      {pending ? (
        <div className="spinner-line">
          <span className="spinner" /> Generating…
        </div>
      ) : failed ? (
        <div className="error">
          {n.error ?? 'Failed'}{' '}
          <button className="nodrag" onClick={() => st().retry(canvasId, n.id)}>
            Retry
          </button>
        </div>
      ) : editing ? (
        <textarea
          className="nodrag nowheel edit"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commitEdit();
            if (e.key === 'Escape') {
              setDraft(n.text);
              setEditing(false);
            }
          }}
        />
      ) : (
        <div
          ref={textRef}
          className={`text level-${level} ${n.kind === 'response' ? 'nodrag selectable' : ''} nowheel`}
          onMouseUp={onMouseUp}
          onDoubleClick={() => {
            setDraft(n.text);
            setEditing(true);
          }}
          title={n.kind === 'response' ? 'Highlight text to extract a concept · double-click to edit' : 'Double-click to edit'}
        >
          {shown}
        </div>
      )}

      {span && (
        <button
          className="extract nodrag"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            st().extractConcept(n.id, span);
            setSpan('');
            window.getSelection()?.removeAllRanges();
          }}
        >
          ➜ Extract “{span.length > 30 ? span.slice(0, 30) + '…' : span}” as node
        </button>
      )}

      {n.kind === 'prompt' && canGenerateFrom && !selected && (
        <button className="inline-ask nodrag" onClick={() => st().ask(n.id)}>
          Ask ▸
        </button>
      )}

      {n.childCanvasId && childTitle && (
        <div className="child-link nodrag">
          <button onClick={() => st().setActive(n.childCanvasId!)}>↘ open “{childTitle}”</button>
          <button onClick={() => st().setSplit(n.childCanvasId!)}>side by side</button>
        </div>
      )}

      {isAnswer && !pending && !failed && (
        <div className="thread nodrag nowheel">
          <button className="link small" onClick={() => setShowThread((v) => !v)}>
            {showThread ? '▾' : '▸'} Ask about this answer{thread?.length ? ` (${thread.length})` : ''}
          </button>
          {showThread && (
            <>
              {thread?.map((t, i) => (
                <div key={i} className="turn">
                  <div className="q">{t.q}</div>
                  <div className={`a ${t.status === 'error' ? 'error' : ''}`}>
                    {t.status === 'pending' ? (
                      <>
                        <span className="spinner" /> thinking…
                      </>
                    ) : (
                      t.a
                    )}
                  </div>
                </div>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  st().followup(n.id, followDraft); // P6
                  setFollowDraft('');
                }}
              >
                <input
                  value={followDraft}
                  onChange={(e) => setFollowDraft(e.target.value)}
                  placeholder="e.g. Can you simplify the second point?"
                />
              </form>
            </>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const NodeCard = memo(NodeCardImpl);
