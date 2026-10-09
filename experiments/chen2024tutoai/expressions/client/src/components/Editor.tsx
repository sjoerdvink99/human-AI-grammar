import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../../../server/types.ts';
import { current } from '../../../server/current.ts';
import { api, fmt, type ProjectView } from '../api';
import StepsPanel from './StepsPanel';
import ObjectsPanel from './ObjectsPanel';
import DependencyGraphView from './DependencyGraphView';
import PipelineStatus from './PipelineStatus';

export type Edit = (patch: Partial<Project>) => void;

/** Process 4: the editor that owns every representation once processes 1–3 have produced them. */
export default function Editor({ id }: { id: string }) {
  const [project, setProject] = useState<ProjectView | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<'idle' | 'pending' | 'saved'>('idle');
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [previewKey, setPreviewKey] = useState(0);
  const pending = useRef<Partial<Project>>({});
  const timer = useRef<number | undefined>(undefined);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoTime, setVideoTime] = useState(0);

  const load = useCallback(() => api.get(id).then(setProject).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  // Poll while the pipeline (processes 1–3) is running.
  const busy = !!project && (project.running || Object.values(project.processes).some((p) => p.status === 'running'));
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(load, 2000);
    return () => window.clearInterval(t);
  }, [busy, load]);

  const flush = useCallback(async () => {
    const body = pending.current;
    pending.current = {};
    if (!Object.keys(body).length) return;
    try {
      await api.patch(id, body);
      setSaving('saved');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  const edit: Edit = useCallback(
    (patch) => {
      setProject((p) => (p ? { ...p, ...patch } : p));
      Object.assign(pending.current, patch);
      setSaving('pending');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 500);
    },
    [flush],
  );
  useEffect(() => () => void flush(), [flush]);

  const seek = useCallback((t: number) => {
    const v = videoRef.current;
    if (v) {
      v.currentTime = t;
      v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, []);

  const cur = useMemo(() => (project ? current(project) : null), [project]);

  if (error && !project) return <main className="pad error">{error}</main>;
  if (!project || !cur) return <main className="pad">Loading…</main>;

  const ready = project.processes.p3.status === 'done' && !busy;

  async function regenerate(which: 'p1' | 'p2') {
    const what = which === 'p1' ? 'steps and thumbnails' : 'objects and their regions';
    if (!confirm(`Regenerate ${what}? Your edits to them and to the dependency graph will be replaced.`)) return;
    await flush();
    try {
      setProject(await api.run(id, which));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function recompose() {
    if (project!.dependencies_3 && !confirm('Recompose the dependency graph from the objects? Manual edge edits will be replaced.')) return;
    await flush();
    setProject(await api.compose(id));
  }

  const activeSeg = project.transcript_1.findIndex((s) => videoTime >= s.start && videoTime < s.end);

  return (
    <main className="editor">
      <div className="editor-head">
        <input className="title-input" value={project.name} onChange={(e) => edit({ name: e.target.value })} />
        <span className="muted save">{saving === 'pending' ? 'Saving…' : saving === 'saved' ? 'All changes saved' : ''}</span>
        <div className="tabs">
          <button className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>
            Edit
          </button>
          <button
            className={tab === 'preview' ? 'on' : ''}
            disabled={!ready}
            onClick={async () => {
              await flush();
              setPreviewKey((k) => k + 1);
              setTab('preview');
            }}
          >
            Preview tutorial
          </button>
          <a
            className={`button primary ${ready ? '' : 'disabled'}`}
            href={ready ? api.tutorialUrl(id, true) : undefined}
            onClick={() => flush()}
          >
            Export HTML
          </a>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <PipelineStatus project={project} onRegenerate={regenerate} />

      {tab === 'preview' ? (
        <iframe key={previewKey} className="preview" src={api.tutorialUrl(id)} title="Tutorial preview" />
      ) : (
        <>
          <div className="columns">
            <section className="col media">
              <video
                ref={videoRef}
                src={api.videoUrl(id)}
                controls
                onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
              />
              <h3>Transcript</h3>
              <div className="transcript">
                {project.transcript_1.map((s, i) => (
                  <p key={i} className={i === activeSeg ? 'active' : ''} onClick={() => seek(s.start)}>
                    <span className="ts">{fmt(s.start)}</span> {s.text}
                  </p>
                ))}
              </div>
            </section>
            <section className="col">
              <StepsPanel project={project} cur={cur} edit={edit} ready={ready} seek={seek} videoTime={videoTime} />
            </section>
            <section className="col">
              <ObjectsPanel project={project} cur={cur} edit={edit} ready={ready} />
            </section>
          </div>
          <section className="card graph-card">
            <DependencyGraphView project={project} cur={cur} edit={edit} ready={ready} onRecompose={recompose} />
          </section>
        </>
      )}
    </main>
  );
}
