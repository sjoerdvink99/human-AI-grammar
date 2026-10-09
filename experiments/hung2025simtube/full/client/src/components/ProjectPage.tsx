import { useCallback, useEffect, useState } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api, fileUrl } from '../api.ts';
import { countComments } from './Home.tsx';
import { PipelineProgress } from './PipelineProgress.tsx';
import { CommentSection } from './CommentSection.tsx';
import { PersonaCrafter } from './PersonaCrafter.tsx';
import { AnalysisPanel } from './AnalysisPanel.tsx';
import { ResimulateDialog } from './ResimulateDialog.tsx';

export function ProjectPage({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [showResim, setShowResim] = useState(false);

  const load = useCallback(() => api.getProject(id).then(setProject).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  // Poll while process 1 is running.
  useEffect(() => {
    if (project?.status !== 'processing') return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [project?.status, load]);

  if (error) return <p className="error">{error}</p>;
  if (!project) return <p className="muted">Loading…</p>;
  const m = project.video_metadata;
  const ready = project.status === 'ready' && project.comments;

  return (
    <div className="watch">
      <div className="watch-main">
        <video className="player" src={fileUrl(project, project.videoFile)} poster={fileUrl(project, project.thumbnailFile)} controls />
        <h1 className="video-title">{m.title}</h1>
        <div className="channel-row">
          <span className="avatar creator">{m.channelName.slice(0, 1).toUpperCase()}</span>
          <strong>{m.channelName}</strong>
          <span className="badge">Unpublished preview</span>
        </div>
        <div className="description-box">
          <div className="muted small">{fmtDur(m.durationSec)}{m.category ? ` · ${m.category}` : ''}{m.tags.length ? ' · ' + m.tags.map((t) => '#' + t.replace(/\s+/g, '')).join(' ') : ''}</div>
          <p>{m.description || <span className="muted">No description.</span>}</p>
        </div>

        {project.status !== 'ready' && (
          <PipelineProgress project={project} onRetry={async () => { setProject(await api.resimulate(project.id, new FormData())); }} />
        )}

        {ready && (
          <>
            <AnalysisPanel project={project} />
            <div className="comments-header">
              <h2>{countComments(project)} Comments <span className="muted small">simulated</span></h2>
              <button className="ghost" onClick={() => setShowResim(true)}>↻ Re-simulate comments</button>
            </div>
            <CommentSection project={project} onUpdate={setProject} />
          </>
        )}
      </div>
      <aside className="watch-side">
        {ready ? <PersonaCrafter project={project} onUpdate={setProject} /> : (
          <div className="card muted">Once the simulated comments are ready you can reply to commenters and describe your own audience personas here.</div>
        )}
      </aside>
      {showResim && <ResimulateDialog project={project} onClose={() => setShowResim(false)} onStarted={(p) => { setShowResim(false); setProject(p); }} />}
    </div>
  );
}

export const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
