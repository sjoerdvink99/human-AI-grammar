import { useEffect, useState } from 'react';
import { api } from './api';
import { decompose } from './tools/decompose';
import { Workspace } from './Workspace';

type ProjectSummary = Awaited<ReturnType<typeof api.list>>[number];

export function App() {
  const [projectId, setProjectId] = useState<string | null>(() => new URLSearchParams(location.search).get('p'));
  const open = (id: string | null) => {
    setProjectId(id);
    history.replaceState(null, '', id ? `?p=${id}` : location.pathname);
  };
  return projectId ? <Workspace projectId={projectId} onClose={() => open(null)} /> : <Home onOpen={open} />;
}

function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [fps, setFps] = useState(1);
  const [maxFrames, setMaxFrames] = useState(180);
  const [progress, setProgress] = useState<{ msg: string; frac: number } | null>(null);
  const [error, setError] = useState('');

  const refresh = () => api.list().then(setList).catch((e) => setError(e.message));
  useEffect(() => { refresh(); }, []);

  // process 1: r1 -> [tool decompose] -> r2* + r3*
  async function importVideo() {
    if (!file) return;
    setError('');
    try {
      const d = await decompose(file, fps, maxFrames, (msg, frac) => setProgress({ msg, frac }));
      const p = await api.create({ name: file.name, duration: d.duration, fps: d.fps, width: d.width, height: d.height });
      const batch = 20;
      for (let i = 0; i < d.frames.length; i += batch) {
        setProgress({ msg: `Uploading ${Math.min(i + batch, d.frames.length)}/${d.frames.length}`, frac: i / d.frames.length });
        await api.uploadMedia(p.id, { frames: d.frames.slice(i, i + batch), clips: d.clips.slice(i, i + batch) });
      }
      onOpen(p.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="home">
      <h1>System X <span className="muted">· AI-assisted video annotation</span></h1>
      <section className="card">
        <h2>Import a video</h2>
        <p className="muted">The video is split in your browser into sampled frames and the audio clip around each frame.</p>
        <div className="row">
          <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <label>Frames per second <input type="number" min={0.1} max={10} step={0.1} value={fps} onChange={(e) => setFps(Number(e.target.value))} /></label>
          <label>Max frames <input type="number" min={10} max={1000} value={maxFrames} onChange={(e) => setMaxFrames(Number(e.target.value))} /></label>
          <button className="primary" disabled={!file || !!progress} onClick={importVideo}>Decompose &amp; open</button>
        </div>
        {progress && <div className="progress"><div style={{ width: `${progress.frac * 100}%` }} /><span>{progress.msg}</span></div>}
        {error && <div className="error">{error}</div>}
      </section>
      <section className="card">
        <h2>Projects</h2>
        {!list.length && <p className="muted">No projects yet.</p>}
        <ul className="projects">
          {list.map((p) => (
            <li key={p.id}>
              <button className="link" onClick={() => onOpen(p.id)}>{p.name}</button>
              <span className="muted">{p.frames} frames · {p.annotations} annotations · {new Date(p.createdAt).toLocaleString()}</span>
              <button className="ghost" onClick={async () => { if (confirm(`Delete ${p.name}?`)) { await api.remove(p.id); refresh(); } }}>Delete</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
