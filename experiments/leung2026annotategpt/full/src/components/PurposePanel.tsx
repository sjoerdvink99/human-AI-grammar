// Process 2 UI: shows what the tools extracted, model_1's purpose_options (with loading / regenerate),
// and takes the reviewer's [human specify] -> confirmed_purpose.
import { useState } from 'react';
import type { AnnotatedText, AnnotationImages, HistoryEntry, StrokeType } from '../types';

export interface PurposeSession {
  clusterId: string;
  stage: 'extracting' | 'inferring' | 'options' | 'saving' | 'error';
  strokeTypes?: StrokeType[];
  annotatedText?: AnnotatedText;
  annotationImages?: AnnotationImages;
  historyMatches?: HistoryEntry[];
  /** Every round of purpose_options; the last is current, earlier ones stay selectable. */
  rounds: string[][];
  error?: string;
  confirmedPurpose?: string;
}

interface Props {
  session: PurposeSession;
  onConfirm: (purpose: string) => void;
  onRegenerate: () => void;
  onRetry: () => void;
  onClose: () => void;
}

const pretty = (t: string) => t.replace('_', ' ');

export function PurposePanel({ session, onConfirm, onRegenerate, onRetry, onClose }: Props) {
  const [custom, setCustom] = useState('');
  const [showEarlier, setShowEarlier] = useState(false);
  const current = session.rounds[session.rounds.length - 1] ?? [];
  const earlier = session.rounds.slice(0, -1).flat();
  const busy = session.stage === 'extracting' || session.stage === 'inferring' || session.stage === 'saving';

  return (
    <section className="panel purpose-panel">
      <header>
        <h2>Annotation purpose</h2>
        <button className="icon" onClick={onClose} aria-label="Close">×</button>
      </header>

      {session.annotationImages && (
        <div className="thumbs">
          <img src={session.annotationImages.closeUp} alt="Close-up of the annotation" />
        </div>
      )}
      {session.strokeTypes && (
        <div className="chips">
          {session.strokeTypes.map((t, i) => <span key={i} className="chip">{pretty(t)}</span>)}
        </div>
      )}
      {session.annotatedText?.marked && (
        <blockquote className="marked">“{session.annotatedText.marked}”</blockquote>
      )}
      {!!session.historyMatches?.length && (
        <p className="muted small">Using {session.historyMatches.length} similar past annotation{session.historyMatches.length > 1 ? 's' : ''}.</p>
      )}

      {session.confirmedPurpose && session.stage !== 'inferring' && (
        <div className="confirmed">
          <span className="muted small">Confirmed purpose</span>
          <p>{session.confirmedPurpose}</p>
        </div>
      )}

      {session.stage === 'extracting' && <p className="loading">Reading the annotation…</p>}
      {session.stage === 'inferring' && <p className="loading">Inferring what this mark is for…</p>}
      {session.stage === 'error' && (
        <div className="error">
          <p>{session.error}</p>
          <button onClick={onRetry}>Try again</button>
        </div>
      )}

      {session.stage !== 'inferring' && current.length > 0 && (
        <>
          <p className="muted small">{session.confirmedPurpose ? 'Change purpose:' : 'What is this annotation for?'}</p>
          <div className="options">
            {current.map((o) => (
              <button key={o} className="option" disabled={busy} onClick={() => onConfirm(o)}>{o}</button>
            ))}
          </div>
          {earlier.length > 0 && (
            <div className="earlier">
              <button className="link" onClick={() => setShowEarlier((v) => !v)}>
                {showEarlier ? 'Hide' : 'Show'} earlier suggestions ({earlier.length})
              </button>
              {showEarlier && (
                <div className="options">
                  {earlier.map((o) => (
                    <button key={o} className="option earlier-option" disabled={busy} onClick={() => onConfirm(o)}>{o}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button className="secondary" disabled={busy} onClick={onRegenerate}>↻ Suggest different purposes</button>
        </>
      )}

      {(session.stage === 'options' || session.stage === 'error') && (
        <form
          className="custom"
          onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { onConfirm(custom.trim()); setCustom(''); } }}
        >
          <label className="muted small" htmlFor="custom-purpose">Or write your own</label>
          <textarea id="custom-purpose" rows={2} value={custom} onChange={(e) => setCustom(e.target.value)}
            placeholder="e.g. Informal word choice — use a more academic term" />
          <button type="submit" disabled={!custom.trim()}>Confirm</button>
        </form>
      )}
      {session.stage === 'saving' && <p className="loading">Saving…</p>}
    </section>
  );
}
