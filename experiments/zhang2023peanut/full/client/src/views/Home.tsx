import { useEffect, useState } from 'react';
import type { Project, VideoMeta } from '../../../shared/types';
import { api } from '../api';
import { decomposeVideo } from '../tools/decompose';

/** Opens video_1 and runs tool decompose (frames_1* + audio_clips_1*). */
export function Home({ onOpen }: { onOpen: (p: Project) => void }) {
  const [list, setList] = useState<(VideoMeta & { keyframes: number })[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [fps, setFps] = useState(4);
  const [progress, setProgress] = useState<{ msg: string; frac: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.listProjects().then(setList).catch(() => undefined); }, []);

  async function start() {
    if (!file) return;
    setError(null);
    try {
      const d = await decomposeVideo(file, fps, 240, (msg, frac) => setProgress({ msg, frac }));
      setProgress({ msg: 'Uploading frames…', frac: 1 });
      onOpen(await api.createProject(file, d));
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  }

  return (
    <div className="home">
      <h1>Sounding-object annotator</h1>
      <p className="muted">Link every sound in a video to the box of the object making it. Models suggest; you decide.</p>
      <div className="card">
        <div className="card-title">New video</div>
        <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="file" />
        <label className="small">Frames per second <input type="number" min={1} max={10} value={fps} onChange={(e) => setFps(+e.target.value)} /></label>
        <span className="muted small">(at most 240 frames are sampled)</span>
        <button className="primary" disabled={!file || !!progress} onClick={start} data-testid="open">Open video</button>
        {progress && (
          <div className="progress"><div style={{ width: `${progress.frac * 100}%` }} /><span>{progress.msg}</span></div>
        )}
        {error && <div className="error">{error}</div>}
      </div>
      {list.length > 0 && (
        <div className="card">
          <div className="card-title">Continue</div>
          <ul className="projects">
            {list.map((p) => (
              <li key={p.id}>
                <button className="link" onClick={() => api.getProject(p.id).then(onOpen)}>{p.name}</button>
                <span className="muted"> {p.frameCount} frames · {p.keyframes} keyframes</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
