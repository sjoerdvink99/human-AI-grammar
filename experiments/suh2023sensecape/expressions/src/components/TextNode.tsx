import { memo, useCallback, useRef, useState } from 'react';
import { Handle, NodeToolbar, Position, useStore as useFlowStore, type NodeProps } from '@xyflow/react';
import { askFollowup, askNode, diveIn, explainNode, extractSpan, questionsFor, subtopicsFor, abstractResponse } from '../actions';
import { useStore } from '../store';
import type { CanvasNode, Exchange, SemanticLevel } from '../types';
import { displayedText, effectiveLevel } from '../tools';

const ORIGIN_LABEL = { user: 'Note', question: 'Question', subtopic: 'Subtopic', explanation: 'Explanation', extracted: 'Extract' } as const;
const LEVEL_LABEL: Record<SemanticLevel, string> = { full: 'Full text', lines: 'Line summaries', summary: 'Summary', keywords: 'Keywords' };

function TextNodeImpl({ id, data, selected }: NodeProps<CanvasNode>) {
  const cid = useStore((s) => s.activeId);
  const levelMode = useStore((s) => s.levelMode);
  const childTopic = useStore((s) => (data.childCanvasId ? s.canvases[data.childCanvasId]?.topic : undefined));
  const update = useStore((s) => s.updateNodeData);
  const del = useStore((s) => s.deleteNode);
  const setActive = useStore((s) => s.setActive);
  const zoom = useFlowStore((s) => s.transform[2]);
  const level = effectiveLevel(levelMode, zoom);

  const asked = data.thread.length > 0;
  const busy = !!data.busy || data.thread.some((x) => x.status === 'loading');

  return (
    <div className={`tnode origin-${data.origin} ${selected ? 'selected' : ''} ${asked ? 'chat' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />

      <NodeToolbar isVisible={selected && !busy} position={Position.Top} className="node-toolbar">
        {!asked && <button onClick={() => askNode(cid, id)} title="Ask the model about this node (model_1)">💬 Ask</button>}
        <button onClick={() => explainNode(cid, id)} title="Explain this node (model_1)">💡 Explain</button>
        <button onClick={() => questionsFor(cid, id)} title="Suggest follow-up questions (model_2)">❓ Questions</button>
        <button onClick={() => subtopicsFor(cid, id)} title="Suggest subtopics (model_2)">🌿 Subtopics</button>
        <button onClick={() => diveIn(cid, id)} title="Open a child canvas for this topic">⤵ {data.childCanvasId ? 'Open subcanvas' : 'Dive in'}</button>
        <button className="danger" onClick={() => del(cid, id)} title="Delete node">✕</button>
      </NodeToolbar>

      <div className="tnode-head">
        <span className="badge">{asked ? 'Chat' : ORIGIN_LABEL[data.origin]}</span>
        {asked && level !== 'full' && <span className="level-tag">{LEVEL_LABEL[level]}</span>}
      </div>

      <AutoTextarea
        value={data.text}
        placeholder={data.origin === 'user' ? 'Type a question or topic… (select the node to Ask)' : ''}
        onChange={(text) => update(cid, id, { text })}
        onSubmit={() => !asked && askNode(cid, id)}
        className={asked ? 'prompt-text' : ''}
        big={!asked && level === 'keywords'}
      />

      {data.thread.map((ex, i) => (
        <ExchangeView key={ex.id} cid={cid} nid={id} ex={ex} index={i} level={level} />
      ))}

      {asked && data.thread[0]?.status !== 'loading' && <FollowupInput cid={cid} nid={id} />}

      {data.busy && <div className="status"><span className="spinner" /> {data.busy}</div>}
      {data.error && (
        <div className="error">
          {data.error} <button className="link" onClick={() => update(cid, id, { error: null })}>dismiss</button>
        </div>
      )}
      {data.childCanvasId && childTopic && (
        <button className="subcanvas-link nodrag" onClick={() => setActive(data.childCanvasId!)}>
          ⤵ Subcanvas: {childTopic}
        </button>
      )}
    </div>
  );
}

function ExchangeView({ cid, nid, ex, index, level }: { cid: string; nid: string; ex: Exchange; index: number; level: SemanticLevel }) {
  const [span, setSpan] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const shown = ex.status === 'ready' ? displayedText(ex, level) : null;

  // Process 10: text_span_1 — a DOM selection inside the full-text answer
  const onMouseUp = useCallback(() => {
    const sel = window.getSelection();
    const t = sel?.toString().trim();
    if (t && ref.current && sel?.anchorNode && ref.current.contains(sel.anchorNode)) setSpan(t);
    else setSpan(null);
  }, []);

  return (
    <div className="exchange">
      {index > 0 && <div className="followup-q">↳ {ex.prompt}</div>}
      {ex.status === 'loading' && <div className="status"><span className="spinner" /> Generating response…</div>}
      {ex.status === 'error' && (
        <div className="error">
          {ex.error}{' '}
          <button className="link nodrag" onClick={() => (index === 0 ? askNode(cid, nid) : askFollowup(cid, nid, ex.prompt, ex.id))}>retry</button>
        </div>
      )}
      {shown && (
        <div ref={ref} className={`answer nodrag nowheel level-${shown.level}`} onMouseUp={onMouseUp}>
          {shown.level === 'keywords' ? (
            <div className="keywords">{shown.lines.map((k, i) => <span key={i} className="kw">{k}</span>)}</div>
          ) : shown.level === 'lines' ? (
            <ul>{shown.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          ) : (
            shown.lines.map((p, i) => <p key={i}>{p}</p>)
          )}
        </div>
      )}
      {span && (
        <div className="span-popup nodrag">
          <span className="span-preview">“{span.length > 50 ? span.slice(0, 50) + '…' : span}”</span>
          <button onClick={() => { extractSpan(cid, nid, span); setSpan(null); window.getSelection()?.removeAllRanges(); }}>⇢ Extract to node</button>
          <button className="link" onClick={() => setSpan(null)}>✕</button>
        </div>
      )}
      {ex.status === 'ready' && (
        <div className="ex-meta">
          {ex.abstractions?.status === 'loading' && <span className="muted"><span className="spinner small" /> abstracting…</span>}
          {ex.abstractions?.status === 'error' && (
            <span className="muted">abstractions failed <button className="link nodrag" onClick={() => abstractResponse(cid, nid, ex.id)}>retry</button></span>
          )}
          {index === 0 && <button className="link nodrag" onClick={() => askNode(cid, nid)} title="Generate the response again">↻ regenerate</button>}
        </div>
      )}
    </div>
  );
}

function FollowupInput({ cid, nid }: { cid: string; nid: string }) {
  const [q, setQ] = useState('');
  const submit = () => { if (q.trim()) { void askFollowup(cid, nid, q); setQ(''); } };
  return (
    <div className="followup nodrag">
      <input value={q} placeholder="Ask a follow-up…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      <button onClick={submit} disabled={!q.trim()}>↵</button>
    </div>
  );
}

function AutoTextarea({ value, onChange, onSubmit, placeholder, className, big }: { value: string; onChange: (v: string) => void; onSubmit: () => void; placeholder: string; className?: string; big?: boolean }) {
  return (
    <textarea
      className={`node-text nodrag ${className ?? ''} ${big ? 'big' : ''}`}
      value={value}
      placeholder={placeholder}
      rows={Math.max(1, Math.min(8, Math.ceil(value.length / 38) + (value.match(/\n/g)?.length ?? 0)))}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSubmit(); }
      }}
    />
  );
}

export const TextNode = memo(TextNodeImpl);
