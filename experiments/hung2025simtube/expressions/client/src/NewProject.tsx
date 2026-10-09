import { useState } from 'react';
import { api, type MetadataInput, type PipelineSettings } from './api.ts';
import { MetadataForm } from './MetadataForm.tsx';
import { SettingsFields } from './SettingsFields.tsx';

export const DEFAULT_SETTINGS: PipelineSettings = { maxFrames: 12, topK: 8, threads: 3, repliesPerThread: 3 };

/** Starting state of process 1: video_1 + video_metadata_1 + thumbnail_1 (+ personas_1 from the library). */
export function NewProject() {
  const [video, setVideo] = useState<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [meta, setMeta] = useState<MetadataInput>({ title: '', description: '', tags: [], channel: '', category: '' });
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!video) return setError('Choose a video file.');
    if (!meta.title.trim()) return setError('Give the video a title.');
    setBusy(true);
    setError('');
    try {
      const p = await api.create(video, thumbnail, meta, settings);
      location.hash = `p/${p.id}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card new-project" onSubmit={submit}>
      <h1>Preview your comment section</h1>
      <p className="muted">
        Upload a video with its title, description and thumbnail. System X watches it, picks viewers from the persona library whose
        interests match it, and writes the comments they would leave. You can then reply to them or invite a viewer you describe yourself.
      </p>
      <label className={`dropzone ${video ? 'has-file' : ''}`}>
        <input
          type="file"
          accept="video/*"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setVideo(f);
            if (f && !meta.title) setMeta({ ...meta, title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
          }}
        />
        {video ? (
          <>
            <strong>{video.name}</strong>
            <span className="muted small">{(video.size / 1e6).toFixed(1)} MB · click to change</span>
          </>
        ) : (
          <>
            <strong>Choose a video file</strong>
            <span className="muted small">MP4, MOV, WebM… The audio is transcribed locally.</span>
          </>
        )}
      </label>
      <MetadataForm value={meta} onChange={setMeta} thumbnail={thumbnail} onThumbnail={setThumbnail} />
      <details className="advanced">
        <summary>Simulation settings</summary>
        <SettingsFields value={settings} onChange={setSettings} />
      </details>
      {error && <div className="error">{error}</div>}
      <button className="primary big" disabled={busy}>
        {busy ? 'Uploading…' : 'Simulate comments'}
      </button>
    </form>
  );
}
