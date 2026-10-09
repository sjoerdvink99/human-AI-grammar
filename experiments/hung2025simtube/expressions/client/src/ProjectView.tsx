import { useCallback, useEffect, useState } from 'react';
import { api, fmtTime, media, timeAgo, type Comment, type MetadataInput, type Project } from './api.ts';
import { CommentTree } from './CommentTree.tsx';
import { CustomPersona } from './CustomPersona.tsx';
import { PipelineInspector } from './PipelineInspector.tsx';
import { MetadataForm } from './MetadataForm.tsx';
import { SettingsFields } from './SettingsFields.tsx';
import { DEFAULT_SETTINGS } from './NewProject.tsx';

export function ProjectView({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => api.project(id).then(setProject).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const running = project?.runs.some((r) => r.status === 'running');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [running, load]);

  if (error) return <div className="card error">{error}</div>;
  if (!project) return <div className="card">Loading…</div>;

  const run = project.runs.find((r) => r.id === runId) ?? project.runs[project.runs.length - 1];
  const meta = run?.video_metadata ?? project.video_metadata;
  const thumb = run?.thumbnail ?? project.thumbnail;

  const setComments = (comments: Comment[]) => {
    if (!run) return;
    setProject({ ...project, runs: project.runs.map((r) => (r.id === run.id ? { ...r, comments } : r)) });
  };

  return (
    <div className="project">
      <section className="watch">
        <video className="player" src={media(project.id, project.video)} controls poster={thumb ? media(project.id, thumb) : undefined} />
        <h1 className="video-title">{meta.title}</h1>
        <div className="channel-row">
          <div className="avatar creator">{(meta.channel || 'C')[0].toUpperCase()}</div>
          <div>
            <strong>{meta.channel || 'Your channel'}</strong>
            <div className="muted small">
              {meta.category || 'Uncategorized'} · {fmtTime(meta.duration || 0)}
            </div>
          </div>
          <button className="ghost" onClick={() => setEditing(!editing)} disabled={running}>
            {editing ? 'Cancel' : 'Edit details & simulate again'}
          </button>
        </div>
        {editing ? (
          <Rerun project={project} onStarted={(newRunId) => { setEditing(false); setRunId(newRunId); load(); }} />
        ) : (
          <div className="description-box">
            {meta.tags.length > 0 && <div className="tags">{meta.tags.map((t) => <span key={t}>#{t}</span>)}</div>}
            <p>{meta.description || <span className="muted">No description.</span>}</p>
            {thumb && (
              <div className="thumb-inline">
                <span className="muted small">Thumbnail used</span>
                <img src={media(project.id, thumb)} alt="thumbnail" />
              </div>
            )}
          </div>
        )}
        {run?.summary && (
          <div className="summary-box">
            <div className="label">What the viewers saw (AI summary)</div>
            <p>{run.summary}</p>
            <div className="chips">{run.keywords?.map((k) => <span key={k} className="chip">{k}</span>)}</div>
          </div>
        )}
        {project.runs.length > 1 && (
          <div className="runs">
            <span className="label">Simulation rounds</span>
            {project.runs.map((r, i) => (
              <button key={r.id} className={`run-pill ${r.id === run?.id ? 'active' : ''} ${r.status}`} onClick={() => setRunId(r.id)}>
                #{i + 1} · {r.video_metadata.title.slice(0, 28)} · {timeAgo(r.createdAt)}
                {r.status === 'running' ? ' ⏳' : r.status === 'error' ? ' ⚠' : ''}
              </button>
            ))}
          </div>
        )}
        {run && <PipelineInspector project={project} run={run} />}
      </section>

      <section className="comments-col">
        {!run ? (
          <p className="muted">No simulation yet.</p>
        ) : run.status === 'running' ? (
          <Progress run={run} />
        ) : run.status === 'error' ? (
          <div className="error">
            Simulation failed: {run.error}
            <div className="small">Use "Edit details & simulate again" to retry.</div>
          </div>
        ) : (
          <>
            <CommentTree project={project} run={run} onComments={setComments} />
            <CustomPersona project={project} run={run} onComments={setComments} />
          </>
        )}
      </section>
    </div>
  );
}

function Progress({ run }: { run: Project['runs'][number] }) {
  return (
    <div className="progress card">
      <h3>Viewers are watching your video…</h3>
      <ol>
        {run.stages.map((s) => (
          <li key={s.id} className={s.status}>
            <span className="dot" />
            <span>{s.label}</span>
            <code className="muted small">{s.actor}</code>
            {s.status === 'running' && <span className="spinner" />}
          </li>
        ))}
      </ol>
      <p className="muted small">The first run downloads the local speech and embedding models, which takes longer.</p>
    </div>
  );
}

function Rerun({ project, onStarted }: { project: Project; onStarted: (runId: string) => void }) {
  const { duration: _d, ...initial } = project.video_metadata;
  const [meta, setMeta] = useState<MetadataInput>(initial);
  const [thumb, setThumb] = useState<File | null>(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="card rerun">
      <p className="muted small">Change the title, description or thumbnail and run the simulation again. Earlier rounds are kept so you can compare them.</p>
      <MetadataForm value={meta} onChange={setMeta} thumbnail={thumb} onThumbnail={setThumb} currentThumbUrl={project.thumbnail ? media(project.id, project.thumbnail) : null} />
      <details className="advanced">
        <summary>Simulation settings</summary>
        <SettingsFields value={settings} onChange={setSettings} />
      </details>
      {error && <div className="error">{error}</div>}
      <button
        className="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            const r = await api.rerun(project.id, meta, thumb, settings);
            onStarted(r.id);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Starting…' : 'Simulate again'}
      </button>
    </div>
  );
}
