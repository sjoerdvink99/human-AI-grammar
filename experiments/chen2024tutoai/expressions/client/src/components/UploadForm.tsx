import { useState } from 'react';
import { api } from '../api';
import { sampleFrames } from '../sampleFrames';

/** Collects the starting state of processes 1 and 2: video_1 + transcript_1. */
export default function UploadForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [video, setVideo] = useState<File | null>(null);
  const [transcript, setTranscript] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function loadTranscriptFile(f: File) {
    setTranscript(await f.text());
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!video || !transcript.trim()) return;
    setError('');
    try {
      setBusy('Sampling frames from the video…');
      const s = await sampleFrames(video, (d, t) => setBusy(`Sampling frames from the video… ${d}/${t}`));
      setBusy('Uploading…');
      const form = new FormData();
      form.append('video', video);
      form.append('transcript', transcript);
      form.append(
        'meta',
        JSON.stringify({ name, duration: s.duration, width: s.width, height: s.height, frameTimes: s.frames.map((f) => f.t) }),
      );
      s.frames.forEach((f, i) => form.append('frames', f.blob, `frame${i}.jpg`));
      const p = await api.create(form);
      onCreated(p.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  }

  return (
    <form className="card upload" onSubmit={submit}>
      <h1>Turn a how-to video into a step-by-step tutorial</h1>
      <p className="muted">
        Upload a video and its transcript. Models extract the steps and the objects used, choose thumbnails, and find each
        object in the video. You then edit the result and export the tutorial.
      </p>
      <label>
        Title
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. How to repot a plant" />
      </label>
      <label>
        Video
        <input type="file" accept="video/*" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
      </label>
      <label>
        Transcript <span className="muted">(.srt, .vtt, “[mm:ss] text” lines, or plain text)</span>
        <input type="file" accept=".srt,.vtt,.txt,text/*" onChange={(e) => e.target.files?.[0] && loadTranscriptFile(e.target.files[0])} />
      </label>
      <textarea rows={8} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder="…or paste the transcript here" />
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!video || !transcript.trim() || !!busy}>
        {busy || 'Create tutorial'}
      </button>
    </form>
  );
}
