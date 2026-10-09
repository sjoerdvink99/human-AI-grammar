import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { EventTag, TagOption } from '../../../server/types.ts';
import { del, fmt, post, useSessionEvents } from '../api.ts';

/**
 * Process 1 — [human assign]: tag_options_1* → event_tags_1*  (big buttons on a personal device)
 * Process 2 — [human specify]: event_tags_1* → + observation_notes_1*  (note sheet after an action tag)
 *
 * Time base: the live simulation clock, or — when observing a recorded feed — the video's playhead.
 */
export default function Tag() {
  const { id = '' } = useParams();
  const { session } = useSessionEvents(id);
  const [now, setNow] = useState(Date.now());
  const [mode, setMode] = useState<'live' | 'recorded'>('live');
  const [noteFor, setNoteFor] = useState<EventTag | null>(null);
  const [noteText, setNoteText] = useState('');
  const [flash, setFlash] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (session && session.hasVideo && !session.startedAt) setMode('recorded');
  }, [session?.id]);

  if (!session) return <div className="tag-page muted">Loading…</div>;

  const running = !!session.startedAt && !session.stoppedAt;
  const liveT = session.startedAt ? ((session.stoppedAt ? Date.parse(session.stoppedAt) : now) - Date.parse(session.startedAt)) / 1000 : 0;
  const clockT = mode === 'recorded' ? video.current?.currentTime ?? 0 : liveT;
  const canTag = mode === 'recorded' ? session.hasVideo : running;
  const phases = session.tagOptions.filter((o) => o.kind === 'phase');
  const actions = session.tagOptions.filter((o) => o.kind === 'action');
  const currentPhase = [...session.eventTags].filter((t) => t.kind === 'phase' && t.t <= clockT).sort((a, b) => b.t - a.t)[0];

  async function tag(o: TagOption) {
    setErr('');
    try {
      const body: { optionId: string; t?: number } = { optionId: o.id };
      if (mode === 'recorded') body.t = video.current?.currentTime ?? 0;
      const created = await post<EventTag>(`/api/sessions/${id}/tags`, body);
      setFlash(o.id);
      setTimeout(() => setFlash(null), 500);
      if (o.kind === 'action') {
        setNoteFor(created);
        setNoteText('');
      }
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function saveNote() {
    if (!noteFor || !noteText.trim()) return setNoteFor(null);
    await post(`/api/sessions/${id}/notes`, { tagId: noteFor.id, text: noteText });
    setNoteFor(null);
  }

  const notesFor = (tagId: string) => session.observationNotes.filter((n) => n.tagId === tagId);

  return (
    <div className="tag-page" style={{ paddingBottom: noteFor ? 220 : 20 }}>
      <div className="row">
        <Link to="/">← Sessions</Link>
        <span style={{ flex: 1 }} />
        {session.hasVideo && (
          <span className="seg">
            <button className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')}>Live clock</button>
            <button className={mode === 'recorded' ? 'on' : ''} onClick={() => setMode('recorded')}>Recorded feed</button>
          </span>
        )}
      </div>
      <h2 style={{ marginTop: 10 }}>{session.name}</h2>

      {mode === 'recorded' ? (
        <video ref={video} src={`/files/${id}/video.mp4`} controls playsInline style={{ width: '100%', borderRadius: 8, background: '#000' }} />
      ) : null}
      <div className="clock">{fmt(clockT)}</div>
      {mode === 'live' && (
        <div className="row" style={{ justifyContent: 'center' }}>
          {!running ? (
            <button className="primary" onClick={() => post(`/api/sessions/${id}/clock`, { action: 'start' })}>
              {session.startedAt ? 'Restart simulation clock' : 'Start simulation'}
            </button>
          ) : (
            <button className="danger" onClick={() => post(`/api/sessions/${id}/clock`, { action: 'stop' })}>Stop simulation</button>
          )}
        </div>
      )}
      {err && <div className="warn" style={{ marginTop: 8 }}>{err}</div>}

      <h3 style={{ marginTop: 16 }}>Phases {currentPhase && <span className="muted">· now: {currentPhase.label}</span>}</h3>
      <div className="tag-grid">
        {phases.map((o) => (
          <button key={o.id} disabled={!canTag} className={`tag-btn phase ${currentPhase?.optionId === o.id ? 'current' : ''} ${flash === o.id ? 'flash' : ''}`} onClick={() => tag(o)}>
            {o.label}
          </button>
        ))}
      </div>
      <h3 style={{ marginTop: 16 }}>Actions</h3>
      <div className="tag-grid">
        {actions.map((o) => (
          <button key={o.id} disabled={!canTag} className={`tag-btn action ${flash === o.id ? 'flash' : ''}`} onClick={() => tag(o)}>
            {o.label}
          </button>
        ))}
      </div>
      {!canTag && <p className="small muted">{mode === 'live' ? 'Start the simulation to enable tagging.' : 'Load the recorded feed to tag it.'}</p>}

      <h3 style={{ marginTop: 20 }}>Tagged ({session.eventTags.length})</h3>
      <div className="log">
        {[...session.eventTags].reverse().map((t) => (
          <div key={t.id} className="log-item">
            <div className="row">
              <code>{fmt(t.t)}</code>
              <span className={`badge`}>{t.kind}</span>
              <strong style={{ flex: 1 }}>{t.label}</strong>
              {t.source === 'demo-seed' && <span className="badge" title="Example tag written by the demo generator">example</span>}
              {t.kind === 'action' && <button className="ghost small" onClick={() => { setNoteFor(t); setNoteText(''); }}>+ note</button>}
              <button className="ghost danger small" onClick={() => del(`/api/sessions/${id}/tags/${t.id}`)} title="Remove tag">✕</button>
            </div>
            {notesFor(t.id).map((n) => (
              <div key={n.id} className="note">
                “{n.text}” <button className="ghost danger small" onClick={() => del(`/api/sessions/${id}/notes/${n.id}`)}>✕</button>
              </div>
            ))}
          </div>
        ))}
      </div>

      {noteFor && (
        <div className="sheet">
          <div className="inner">
            <strong>Note on “{noteFor.label}” at {fmt(noteFor.t)}</strong>
            <textarea autoFocus rows={3} value={noteText} placeholder="What did you observe? (optional)" onChange={(e) => setNoteText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); }} />
            <div className="row">
              <button className="primary" onClick={saveNote} disabled={!noteText.trim()}>Save note</button>
              <button onClick={() => setNoteFor(null)}>Skip</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
