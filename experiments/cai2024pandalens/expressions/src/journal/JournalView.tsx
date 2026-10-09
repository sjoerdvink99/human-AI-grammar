// Process 5 progress (pending moments) and process 6 (answer the question → summary and next question, repeated).
import { useState } from 'react';
import { api, type VoiceResult } from '../api.ts';
import type { MomentRecord, PendingMoment } from '../../shared/types.ts';
import { VoiceInput } from '../components/VoiceInput.tsx';
import { speak } from '../components/speech.ts';

export function JournalView({ records, pending, refresh }: { records: MomentRecord[]; pending: PendingMoment[]; refresh: () => void }) {
  return (
    <div className="journal">
      {pending.map((p) => (
        <div key={p.id} className="moment pending">
          <img src={p.photoUrl} alt="" />
          <div>
            {p.error ? (
              <>
                <div className="error">Processing failed: {p.error}</div>
                <button onClick={() => api.dismissPending(p.id).then(refresh)}>Dismiss</button>
              </>
            ) : (
              <div className="processing"><span className="spinner" /> {p.step}</div>
            )}
          </div>
        </div>
      ))}
      {!records.length && !pending.length && <p className="muted empty">No moments yet. Capture some on the Capture tab.</p>}
      {[...records].reverse().map((r) => <MomentCard key={r.id} record={r} refresh={refresh} />)}
    </div>
  );
}

function MomentCard({ record: r, refresh }: { record: MomentRecord; refresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const c = r.context;

  const answer = async (v: VoiceResult) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.answer(r.id, v);
      refresh();
      if (updated.question) speak(updated.question);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="moment">
      <img src={r.photoUrl} alt={c.photoCaption} />
      <div className="moment-body">
        <header>
          <strong>{c.timeText}</strong>
          <span className="muted small">
            {r.trigger === 'auto' ? ' · auto-captured' : ' · on command'}
            {c.location && <> · <a href={`https://www.openstreetmap.org/?mlat=${c.location.lat}&mlon=${c.location.lon}#map=17/${c.location.lat}/${c.location.lon}`} target="_blank" rel="noreferrer">📍 {c.location.lat.toFixed(4)}, {c.location.lon.toFixed(4)}</a></>}
            {c.ambientCategory && <> · 🔊 {c.ambientCategory}</>}
          </span>
          <button className="link danger" onClick={() => confirm('Delete this moment?') && api.deleteMoment(r.id).then(refresh)}>Delete</button>
        </header>

        <p className="summary">{r.summary}</p>
        {r.summaryHistory.length > 0 && (
          <button className="link small" onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Hide' : 'Show'} earlier summaries ({r.summaryHistory.length})</button>
        )}
        {showHistory && <ol className="history">{r.summaryHistory.map((s, i) => <li key={i}>{s}</li>)}</ol>}

        {r.qa.length > 0 && (
          <div className="qa">
            {r.qa.map((q, i) => (
              <div key={i}>
                <div className="q">❓ {q.question}</div>
                <div className="a">💬 {q.answer} {q.answerAudioUrl && <audio controls src={q.answerAudioUrl} />}</div>
              </div>
            ))}
          </div>
        )}

        {r.question ? (
          <div className="question">
            <div className="q-current">
              <span>❓ {r.question}</span>
              <button className="link" title="Read aloud" onClick={() => speak(r.question)}>🔊</button>
            </div>
            <VoiceInput submitLabel="Answer" busy={busy} onSubmit={answer} compact />
            <button className="link small" disabled={busy} onClick={() => api.finish(r.id).then(refresh)}>No more questions for this moment</button>
          </div>
        ) : (
          <div className="muted small">✓ Done with questions.</div>
        )}
        {error && <div className="error">{error}</div>}

        <button className="link small" onClick={() => setShowDetails(!showDetails)}>{showDetails ? 'Hide' : 'Show'} details</button>
        {showDetails && (
          <dl className="details">
            <dt>Caption</dt><dd>{c.photoCaption}</dd>
            <dt>Your comment</dt><dd>{c.voiceTranscript || '–'} {r.voiceCommentUrl && <audio controls src={r.voiceCommentUrl} />}</dd>
            <dt>Labels</dt><dd className="chips">{c.photoLabels.map((l) => <span key={l.description} className="chip">{l.description} <small>{Math.round(l.score * 100)}%</small></span>)}</dd>
            <dt>Text in photo</dt><dd>{c.ocrText || '–'}</dd>
          </dl>
        )}
      </div>
    </article>
  );
}
