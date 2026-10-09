// Revision history of one prompt block (process 9): [tool_1 extract] changes* → [tool_1 translate] history_view.
import { useMemo, useState } from 'react';
import { diffLines, diffWords } from 'diff';
import { useStore } from '../store.ts';
import { blockRevisions, extractBlockChanges } from '../tool1/history.ts';

function DiffView({ before, after, mode }: { before: string; after: string; mode: 'words' | 'lines' }) {
  const parts = mode === 'words' ? diffWords(before, after) : diffLines(before, after);
  if (before === after) return <div className={`diff ${mode}`}><span className="same">{after || '(empty)'}</span><div className="nochange">no change</div></div>;
  return (
    <div className={`diff ${mode}`}>
      {parts.map((p, i) => (
        <span key={i} className={p.added ? 'add' : p.removed ? 'del' : 'same'}>{p.value}</span>
      ))}
    </div>
  );
}

export function HistoryPanel() {
  const id = useStore((s) => s.historyBlockId);
  const snapshots = useStore((s) => s.snapshots);
  const blockText = useStore((s) => (id ? s.tree.blocks[id]?.text : undefined));
  const { openHistory, restoreRevision } = useStore.getState();
  const revs = useMemo(() => (id ? blockRevisions(snapshots, id) : []), [id, snapshots]);
  const changes = useMemo(() => (id ? extractBlockChanges(snapshots, id) : []), [id, snapshots]);
  const [sel, setSel] = useState<{ from: number; to: number } | null>(null);
  if (!id) return null;

  const to = sel?.to ?? revs.length - 1;
  const from = sel?.from ?? Math.max(0, revs.length - 2);
  const a = revs[from];
  const b = revs[to];

  return (
    <div className="modal-backdrop" onMouseDown={() => { setSel(null); openHistory(null); }}>
      <div className="modal history" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Revision history</h2>
          <span className="muted">“{(blockText ?? '').slice(0, 80) || '(block deleted)'}” · {revs.length} revisions, {changes.length} changes</span>
          <span className="spacer" />
          <button onClick={() => { setSel(null); openHistory(null); }}>Close</button>
        </div>
        {revs.length === 0 ? (
          <p className="muted">No committed revisions of this block yet. Revisions are recorded when code is generated, updated, edited, or steps are listed.</p>
        ) : (
          <div className="history-body">
            <ol className="timeline">
              {revs.map((r, i) => {
                const ch = changes[i - 1];
                return (
                  <li key={r.version} className={`${i === to ? 'to' : ''} ${i === from ? 'from' : ''}`}>
                    <div className="tl-row">
                      <button className="pill" title="Compare from" onClick={() => setSel({ from: i, to: Math.max(i, to) })}>A</button>
                      <button className="pill" title="Compare to" onClick={() => setSel({ from: Math.min(from, i), to: i })}>B</button>
                      <span className="tl-label">v{r.version} · {r.label}</span>
                    </div>
                    <div className="tl-meta">
                      {new Date(r.time).toLocaleTimeString()}
                      {ch && <> · {ch.promptChanged && 'prompt'}{ch.promptChanged && ch.codeChanged && ' + '}{ch.codeChanged && 'code'} changed</>}
                    </div>
                    <button className="link" onClick={() => restoreRevision(id, r)}>Restore this revision</button>
                  </li>
                );
              })}
            </ol>
            {a && b && (
              <div className="history-diff">
                <div className="muted">Comparing <b>A</b> v{a.version} ({a.label}) → <b>B</b> v{b.version} ({b.label})</div>
                <h3>Prompt</h3>
                <DiffView before={a.text} after={b.text} mode="words" />
                <h3>Code segment</h3>
                <DiffView before={a.code} after={b.code} mode="lines" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
