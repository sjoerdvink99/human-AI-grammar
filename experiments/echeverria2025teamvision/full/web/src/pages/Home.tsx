import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Session } from '../../../server/types.ts';
import { api, del, fmt, post } from '../api.ts';

export function StatusBadges({ s }: { s: Session }) {
  const p = s.processing;
  const label = { vad: 'Speech activity', asr: 'Transcription', coding: 'Communication codes' } as const;
  return (
    <div className="row">
      {(['vad', 'asr', 'coding'] as const).map((k) => (
        <span key={k} className={`badge ${p[k]}`}>
          {label[k]}: {p[k]}
          {k === 'coding' && p[k] === 'running' && p.codingProgress ? ` ${p.codingProgress.done}/${p.codingProgress.total}` : ''}
        </span>
      ))}
    </div>
  );
}

function UploadForm({ s, onDone }: { s: Session; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <form
      className="upload"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr('');
        try {
          await api(`/api/sessions/${s.id}/upload`, { method: 'POST', body: new FormData(e.currentTarget) });
          await post(`/api/sessions/${s.id}/process`);
          onDone();
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>Positions CSV<input type="file" name="positions" accept=".csv" /></label>
      <label>Microphones<input type="file" name="audio" accept=".wav" multiple title="one WAV per student, file name = student id" /></label>
      <label>Video (MP4)<input type="file" name="video" accept="video/mp4" /></label>
      <label>Ward layout<input type="file" name="layout" accept=".json" /></label>
      <p className="small muted">CSV columns: t,student,x,y,orientation (s, m, m, degrees). WAV file names must match student ids.</p>
      {err && <div className="warn">{err}</div>}
      <button className="primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload & analyse'}</button>
    </form>
  );
}

export default function Home() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState('');
  const [uploadFor, setUploadFor] = useState<string | null>(null);
  const nav = useNavigate();
  const load = () => api<Session[]>('/api/sessions').then(setSessions);
  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <div className="topbar">
        <h1>System X · Simulation debrief</h1>
        <span className="spacer" />
        <button
          onClick={async () => {
            const s = await post<Session>('/api/sessions', {});
            nav(`/tag/${s.id}`);
          }}
        >
          + New live simulation
        </button>
        <button
          className="primary"
          disabled={creating}
          onClick={async () => {
            setCreating(true);
            setErr('');
            try {
              await post('/api/sessions/demo', { seedTags: true });
              await load();
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setCreating(false);
            }
          }}
        >
          {creating ? 'Generating synthetic simulation (~1 min)…' : 'Create demo simulation'}
        </button>
      </div>
      <div className="page">
        {err && <div className="warn">{err}</div>}
        {sessions.length === 0 && <p className="muted">No simulations yet. Create a demo simulation, or start a live one and tag it from your phone.</p>}
        <div className="sessions">
          {sessions.map((s) => (
            <div key={s.id} className="card stack">
              <div className="row">
                <h2 style={{ flex: 1, margin: 0 }}>{s.name}</h2>
                <button className="ghost danger small" onClick={async () => { if (confirm('Delete this session and its data?')) { await del(`/api/sessions/${s.id}`); load(); } }}>Delete</button>
              </div>
              <div className="small muted">
                {new Date(s.createdAt).toLocaleString()} · {s.students.length} students · {s.duration ? fmt(s.duration) : 'not recorded yet'} · {s.eventTags.length} tags · {s.observationNotes.length} notes
              </div>
              <StatusBadges s={s} />
              {s.processing.message && <div className="small muted">{s.processing.message}</div>}
              <div className="row">
                <Link className="btn" to={`/tag/${s.id}`}>Tag (observer)</Link>
                <Link className="btn primary" to={`/debrief/${s.id}`}>Debrief</Link>
                <a className="btn" href={`/projector/${s.id}`} target="_blank" rel="noreferrer">Projector ↗</a>
                {!s.demo && <button onClick={() => setUploadFor(uploadFor === s.id ? null : s.id)}>Sensor data…</button>}
                {(s.processing.vad === 'error' || s.processing.coding === 'error') && (
                  <button onClick={() => post(`/api/sessions/${s.id}/process`).then(load)}>Retry analysis</button>
                )}
              </div>
              {uploadFor === s.id && <UploadForm s={s} onDone={() => { setUploadFor(null); load(); }} />}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
