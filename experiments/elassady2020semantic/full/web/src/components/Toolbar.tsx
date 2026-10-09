import type { WorkspaceView } from '../../../shared/types';

interface Props {
  view: WorkspaceView | null;
  busy: boolean;
  touring: boolean;
  onNewCorpus: () => void;
  onUpdateProjection: () => void; // process 5: projection_update
  onUpdateTopics: () => void; // process 6: topic_update
  onToggleTour: () => void; // process 4 trigger
}

export default function Toolbar({ view, busy, touring, onNewCorpus, onUpdateProjection, onUpdateTopics, onToggleTour }: Props) {
  const last = view?.modelLog.find((m) => m.step === 'model_2 train');
  return (
    <header className="toolbar">
      <div className="brand">
        <span className="logo">◎</span> Concept–Topic Workspace
        {view && (
          <span className="muted corpus">
            {view.corpusName} · {view.documentCount} docs · {view.conceptHierarchy.filter((c) => !c.parentId).length} concepts ·{' '}
            {view.topicHierarchy.filter((t) => !t.parentId).length} topics
          </span>
        )}
      </div>
      {view && (
        <div className="actions">
          <button
            onClick={onToggleTour}
            disabled={busy}
            className={touring ? 'active' : ''}
            title="Let the system recommend corrective concept edits one at a time"
          >
            {touring ? 'Stop guided tour' : 'Start guided tour'}
          </button>
          <button onClick={onUpdateProjection} disabled={busy} title="Recompute word positions from the refined concepts">
            Update projection
            {view.conceptsEditedSinceProjection && <span className="stale-dot" title="Concepts changed since the last projection" />}
          </button>
          <button className="primary" onClick={onUpdateTopics} disabled={busy} title="Re-weight keywords from the concepts and retrain the topic model">
            Update TM
            {view.conceptsEditedSinceTopics && <span className="stale-dot" title="Concepts changed since the topic model was trained" />}
          </button>
          <button className="ghost" onClick={onNewCorpus} disabled={busy}>
            New corpus…
          </button>
          {last?.source === 'fallback' && (
            <span className="warn" title={last.error}>
              topic model ran in fallback mode
            </span>
          )}
        </div>
      )}
    </header>
  );
}
