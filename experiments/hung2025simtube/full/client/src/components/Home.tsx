import { useEffect, useState } from 'react';
import type { Project } from '../../../shared/types.ts';
import { api, fileUrl } from '../api.ts';

const CATEGORIES = ['', 'Education', 'Entertainment', 'Gaming', 'Howto & Style', 'Music', 'News & Politics', 'People & Blogs', 'Science & Technology', 'Sports', 'Travel & Events', 'Food', 'Pets & Animals', 'Autos & Vehicles', 'Comedy', 'Film & Animation'];

/** Upload form: the starting state of process 1 — video + video_metadata + thumbnail */
function UploadForm() {
  const [video, setVideo] = useState<File | null>(null);
  const [thumb, setThumb] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const [title, setTitle] = useState('');

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!video) return setError('Choose a video file.');
    const form = new FormData(e.currentTarget);
    form.set('video', video);
    if (thumb) form.set('thumbnail', thumb);
    else form.delete('thumbnail');
    setBusy(true);
    setError('');
    try {
      const p = await api.createProject(form);
      location.hash = `#/p/${p.id}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card upload" onSubmit={submit}>
      <h2>Upload an unpublished video</h2>
      <label
        className={`dropzone ${drag ? 'drag' : ''} ${video ? 'has-file' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) { setVideo(f); if (!title) setTitle(f.name.replace(/\.[^.]+$/, '')); }
        }}
      >
        <input type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0] ?? null; setVideo(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '')); }} />
        {video ? <><strong>{video.name}</strong><span>{(video.size / 1e6).toFixed(1)} MB — click to change</span></> : <><strong>Drop a video here</strong><span>or click to choose a file</span></>}
      </label>
      <div className="grid2">
        <label>Title<input name="title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Channel name<input name="channelName" maxLength={60} placeholder="Shown on your replies" /></label>
      </div>
      <label>Description<textarea name="description" rows={4} maxLength={5000} placeholder="What viewers would read under the video" /></label>
      <div className="grid2">
        <label>Tags<input name="tags" placeholder="comma, separated, tags" /></label>
        <label>Category
          <select name="category">{CATEGORIES.map((c) => <option key={c} value={c}>{c || '—'}</option>)}</select>
        </label>
      </div>
      <label>Thumbnail <span className="muted">(optional — first frame is used otherwise)</span>
        <input type="file" accept="image/*" onChange={(e) => setThumb(e.target.files?.[0] ?? null)} />
      </label>
      {thumb && <img className="thumb-preview" src={URL.createObjectURL(thumb)} alt="thumbnail preview" />}
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || !video}>{busy ? 'Uploading…' : 'Simulate audience comments'}</button>
    </form>
  );
}

export function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => { api.listProjects().then(setProjects).catch(() => {}); }, []);
  return (
    <div className="home">
      <UploadForm />
      <section className="card">
        <h2>Your videos</h2>
        {projects.length === 0 && <p className="muted">No videos yet.</p>}
        <ul className="project-list">
          {projects.map((p) => (
            <li key={p.id}>
              <a href={`#/p/${p.id}`}>
                <img src={fileUrl(p, p.thumbnailFile)} alt="" />
                <div>
                  <strong>{p.video_metadata.title}</strong>
                  <span className="muted">{p.status === 'ready' ? `${countComments(p)} simulated comments` : p.status}</span>
                </div>
              </a>
              <button className="ghost small" title="Delete" onClick={async () => { if (confirm('Delete this video and its comments?')) { await api.deleteProject(p.id); setProjects((x) => x.filter((y) => y.id !== p.id)); } }}>✕</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function countComments(p: Project) {
  return (p.comments ?? []).reduce((n, c) => n + 1 + c.replies.length, 0);
}
