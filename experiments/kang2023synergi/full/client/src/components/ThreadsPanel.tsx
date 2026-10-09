/**
 * Shows thread_hierarchy_2 (recommended research threads).
 * Process 3: [human select] a thread -> [tool_6 select] supporting_contexts grouped by source paper.
 * Process 4: threads and context cards are draggable into the outline (selected_nodes).
 */
import { useState } from 'react';
import type { CitationContext, DragPayload, RunSummary, ThreadNode, ThreadRun } from '../types';

const STAGES: [string, string][] = [
  ['seed_references', 'Resolve cited references'],
  ['citation_graph', 'Two-hop citation graph'],
  ['context_embeddings', 'Embed clip context'],
  ['ranked_papers', 'Rank papers (belief propagation)'],
  ['source_documents', 'Acquire full texts'],
  ['citation_contexts', 'Parse citing sentences'],
  ['citation_embeddings', 'Embed citing sentences'],
  ['relevant_contexts', 'Filter relevant sentences'],
  ['thread_hierarchy', 'Cluster into hierarchy'],
  ['thread_labels', 'Summarize thread labels'],
  ['done', 'Assemble threads'],
];

interface Props {
  runs: RunSummary[];
  run: ThreadRun | null;
  clipsById: Map<string, { text: string }>;
  onSelectRun: (id: string) => void;
  onDeleteRun: (id: string) => void;
  onAddToOutline: (p: DragPayload) => void;
}

export function setDrag(e: React.DragEvent, p: DragPayload) {
  e.dataTransfer.setData('application/x-systemx', JSON.stringify(p));
  e.dataTransfer.effectAllowed = 'copyMove';
}

/** tool_6 select: supporting contexts behind a thread, grouped by source paper. */
export function supportingContexts(t: ThreadNode, run: ThreadRun) {
  const groups = new Map<string, { work: CitationContext['sourceWork']; contexts: CitationContext[] }>();
  for (const id of t.contextIds) {
    const c = run.contexts?.[id];
    if (!c) continue;
    if (!groups.has(c.sourceWork.id)) groups.set(c.sourceWork.id, { work: c.sourceWork, contexts: [] });
    groups.get(c.sourceWork.id)!.contexts.push(c);
  }
  return [...groups.values()].sort((a, b) => b.contexts.length - a.contexts.length);
}

export function ContextCard({ c, runId, compact }: { c: CitationContext; runId?: string; compact?: boolean }) {
  return (
    <div
      className="context-card"
      draggable={!!runId}
      onDragStart={runId ? (e) => setDrag(e, { type: 'context', runId, contextId: c.id }) : undefined}
    >
      <p>{c.text}</p>
      {!compact && c.cited.length > 0 && (
        <details>
          <summary>Cites {c.cited.length} reference(s)</summary>
          <ul className="cited">
            {c.cited.map((b) => (
              <li key={b.key}>{b.raw}</li>
            ))}
          </ul>
        </details>
      )}
      {compact && (
        <small className="muted">
          {c.sourceWork.title.slice(0, 70)} {c.sourceWork.year ? `(${c.sourceWork.year})` : ''}
        </small>
      )}
    </div>
  );
}

function ThreadRow({ t, run, onAdd }: { t: ThreadNode; run: ThreadRun; onAdd: (p: DragPayload) => void }) {
  const [open, setOpen] = useState(false);
  const [evidence, setEvidence] = useState(false);
  const groups = open && (evidence || !t.children.length) ? supportingContexts(t, run) : [];
  const papers = new Set(t.contextIds.map((id) => run.contexts?.[id]?.sourceWork.id)).size;
  return (
    <li className={`thread level-${t.level}`}>
      <div className="thread-row" draggable onDragStart={(e) => setDrag(e, { type: 'thread', runId: run.id, threadId: t.id })}>
        <button className="caret" onClick={() => setOpen(!open)} aria-label={open ? 'collapse' : 'expand'}>
          {open ? '▾' : '▸'}
        </button>
        <span className="thread-label" onClick={() => setOpen(!open)}>
          {t.label}
        </span>
        <span className="badge" title={`${t.contextIds.length} citing sentences from ${papers} papers`}>
          {t.contextIds.length}
        </span>
        <button className="icon add" title="Add to outline" onClick={() => onAdd({ type: 'thread', runId: run.id, threadId: t.id })}>
          +
        </button>
      </div>
      {open && (
        <div className="thread-body">
          {t.children.length > 0 && (
            <ul>
              {t.children.map((c) => (
                <ThreadRow key={c.id} t={c} run={run} onAdd={onAdd} />
              ))}
            </ul>
          )}
          {t.children.length > 0 && (
            <button className="link" onClick={() => setEvidence(!evidence)}>
              {evidence ? 'Hide' : 'Show'} all {t.contextIds.length} citing sentences from {papers} papers
            </button>
          )}
          {groups.map((g) => (
            <div key={g.work.id} className="source-group">
              <div className="source-title">
                <strong>{g.work.title}</strong>
                <small>
                  {g.work.authors.slice(0, 3).join(', ')}
                  {g.work.authors.length > 3 ? ' et al.' : ''} {g.work.year ? `· ${g.work.year}` : ''}{' '}
                  {g.work.venue ? `· ${g.work.venue}` : ''}
                  {g.work.doi && (
                    <>
                      {' · '}
                      <a href={`https://doi.org/${g.work.doi}`} target="_blank" rel="noreferrer">
                        doi
                      </a>
                    </>
                  )}
                </small>
              </div>
              {g.contexts.map((c) => (
                <ContextCard key={c.id} c={c} runId={run.id} />
              ))}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

export function ThreadsPanel({ runs, run, clipsById, onSelectRun, onDeleteRun, onAddToOutline }: Props) {
  const stageIdx = run ? STAGES.findIndex(([k]) => k === run.stage) : -1;
  return (
    <section className="panel threads">
      <header className="panel-head">
        <h2>Research threads</h2>
        <select value={run?.id || ''} onChange={(e) => onSelectRun(e.target.value)} disabled={!runs.length}>
          {!runs.length && <option value="">No runs yet</option>}
          {runs.map((r, i) => (
            <option key={r.id} value={r.id}>
              Run {runs.length - i} · {new Date(r.createdAt).toLocaleTimeString()} · {r.clipIds.length} clip(s) · {r.status}
            </option>
          ))}
        </select>
        {run && run.status !== 'running' && (
          <button className="icon" title="Delete this run" onClick={() => onDeleteRun(run.id)}>
            🗑
          </button>
        )}
      </header>
      <div className="panel-body">
        {!run && (
          <p className="hint">
            Select saved clips in the Outline Editor and press <em>Generate threads</em>. Threads appear here; drag them into
            your outline.
          </p>
        )}
        {run && (
          <details className="run-clips">
            <summary>Seeded by {run.clipIds.length} clip(s){run.seedReferences ? ` · ${run.seedReferences.length} cited papers` : ''}</summary>
            {run.clipIds.map((id) => (
              <p key={id} className="muted">“{clipsById.get(id)?.text.slice(0, 200) ?? 'deleted clip'}”</p>
            ))}
            {run.seedReferences?.map((w) => (
              <p key={w.id} className="seed">📄 {w.title} {w.year ? `(${w.year})` : ''}</p>
            ))}
          </details>
        )}
        {run?.status === 'running' && (
          <ol className="stages">
            {STAGES.map(([k, label], i) => (
              <li key={k} className={i < stageIdx ? 'done' : i === stageIdx ? 'active' : ''}>
                {label}
                {i === stageIdx && <span className="muted"> — {run.log[run.log.length - 1]?.message}</span>}
              </li>
            ))}
          </ol>
        )}
        {run?.status === 'error' && <p className="error">Generation failed: {run.error}</p>}
        {run?.status === 'done' && run.hierarchy && (
          <>
            <p className="hint">
              {run.hierarchy.children.length} threads from {Object.keys(run.contexts || {}).length} citing sentences. Drag a thread or a
              sentence card into the outline, or press +.
            </p>
            <ul className="thread-tree">
              {run.hierarchy.children.map((t) => (
                <ThreadRow key={t.id} t={t} run={run} onAdd={onAddToOutline} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
