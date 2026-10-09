import { useEffect, useState } from 'react';
import type { Project } from '../../shared/types';
import { api } from './api';
import { useProjectState } from './state';
import { Home } from './views/Home';
import { Annotator } from './views/Annotator';
import { ThumbnailReview } from './views/ThumbnailReview';
import { PlaybackReview } from './views/PlaybackReview';
import { Timeline } from './components/Timeline';
import { GroundingStatus } from './components/GroundingStatus';

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('p');
    if (id) api.getProject(id).then(setProject).catch(() => undefined);
  }, []);
  const open = (p: Project) => {
    history.replaceState(null, '', `?p=${p.video.id}`);
    setProject(p);
  };
  if (!project) return <Home onOpen={open} />;
  return <Workspace key={project.video.id} project={project} onClose={() => { history.replaceState(null, '', '/'); setProject(null); }} />;
}

type Tab = 'annotate' | 'thumbnails' | 'playback';

function Workspace({ project, onClose }: { project: Project; onClose: () => void }) {
  const s = useProjectState(project);
  const [tab, setTab] = useState<Tab>('annotate');
  // tool select (process 1): the current frame_1 / audio_clip_1.
  const [index, setIndex] = useState(0);
  const n = project.frames.length;
  const annotated = s.frameAnnotations.length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tab !== 'annotate' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(n - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, n]);

  return (
    <div className="app">
      <header>
        <button className="link" onClick={onClose}>← Videos</button>
        <b className="title">{project.video.name}</b>
        <span className="muted">{n} frames @ {project.video.fps.toFixed(2)} fps · {s.keyframeAnnotations.length} keyframes · {annotated}/{n} frames annotated</span>
        <nav className="seg">
          <button className={tab === 'annotate' ? 'on' : ''} onClick={() => setTab('annotate')}>Annotate</button>
          <button className={tab === 'thumbnails' ? 'on' : ''} onClick={() => setTab('thumbnails')} data-testid="tab-thumbnails">Review: thumbnails</button>
          <button className={tab === 'playback' ? 'on' : ''} onClick={() => setTab('playback')} data-testid="tab-playback">Review: playback</button>
        </nav>
        <GroundingStatus projectId={project.video.id} keyframeCount={s.keyframeAnnotations.length} />
        {s.saving && <span className="muted small">saving…</span>}
        {s.error && <span className="error small">{s.error}</span>}
      </header>
      <main>
        {tab === 'annotate' && (
          <>
            <div className="framenav">
              <button onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0}>◀</button>
              <input type="range" min={0} max={n - 1} value={index} onChange={(e) => setIndex(+e.target.value)} />
              <button onClick={() => setIndex(Math.min(n - 1, index + 1))} disabled={index === n - 1}>▶</button>
              <span>#{index}</span>
            </div>
            <Annotator s={s} index={index} setIndex={setIndex} />
            <Timeline s={s} index={index} setIndex={setIndex} />
          </>
        )}
        {tab === 'thumbnails' && <ThumbnailReview s={s} />}
        {tab === 'playback' && <PlaybackReview s={s} />}
      </main>
    </div>
  );
}
