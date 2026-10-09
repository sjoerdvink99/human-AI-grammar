// Input state of process 1: r1 video + r2 metadata + r3 thumbnail + r4 comments.
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { decomposeVideo } from '../lib/decompose.ts';

export function InputForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [video, setVideo] = useState<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [subtitles, setSubtitles] = useState<File | null>(null);
  const [meta, setMeta] = useState({ title: '', channel: '', url: '', publishedAt: '', description: '' });
  const [comments, setComments] = useState('');
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = (k: keyof typeof meta) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setMeta({ ...meta, [k]: e.target.value });

  async function loadCommentsFile(f: File) {
    setComments(await f.text());
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!video) return setError('Choose a video file.');
    if (!meta.title.trim()) return setError('Enter the video title.');
    setError(null);
    try {
      // tool_1 decompose: r1 → r5* + r6
      const d = await decomposeVideo(video, setProgress);
      setProgress('Uploading');
      const form = new FormData();
      form.append('video', video);
      if (thumbnail) form.append('thumbnail', thumbnail);
      if (subtitles) form.append('subtitles', subtitles);
      d.frames.forEach((f, i) => form.append('frames', f.blob, `frame${i}.jpg`));
      if (d.audio) form.append('audio', d.audio, 'audio.f32');
      form.append('frameTimes', JSON.stringify(d.frames.map((f) => f.time)));
      form.append('duration', String(d.duration));
      form.append('metadata', JSON.stringify(meta));
      form.append('comments', comments);
      const { id } = await api.create(form);
      onCreated(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress(null);
    }
  }

  const commentCount = comments.trim()
    ? comments.trim().startsWith('[')
      ? 'JSON'
      : `${comments.trim().split(/\r?\n/).filter((l) => l.trim()).length} comments`
    : 'no comments';

  return (
    <form className="card input-form" onSubmit={submit}>
      <h2>New video</h2>
      <p className="hint">
        Upload a video with its metadata, thumbnail and viewer comments. The system transcribes and describes the video, keeps the comments that are about
        its content, derives the questions viewers raise, answers them, and lays everything out as a question map you can explore.
      </p>
      <div className="grid2">
        <label>
          Video file <small>(r1)</small>
          <input type="file" accept="video/*" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
        </label>
        <label>
          Thumbnail <small>(r3, optional — defaults to the first keyframe)</small>
          <input type="file" accept="image/*" onChange={(e) => setThumbnail(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <fieldset>
        <legend>Metadata (r2)</legend>
        <div className="grid2">
          <label>
            Title*
            <input value={meta.title} onChange={set('title')} required />
          </label>
          <label>
            Channel
            <input value={meta.channel} onChange={set('channel')} />
          </label>
          <label>
            URL
            <input value={meta.url} onChange={set('url')} />
          </label>
          <label>
            Published
            <input type="date" value={meta.publishedAt} onChange={set('publishedAt')} />
          </label>
        </div>
        <label>
          Description
          <textarea rows={3} value={meta.description} onChange={set('description')} />
        </label>
      </fieldset>
      <fieldset>
        <legend>Viewer comments (r4)</legend>
        <textarea
          rows={7}
          placeholder={'One comment per line, or a JSON array of strings / {"text", "author", "likes"} objects'}
          value={comments}
          onChange={(e) => setComments(e.target.value)}
        />
        <div className="row">
          <input type="file" accept=".txt,.json,.csv" onChange={(e) => e.target.files?.[0] && loadCommentsFile(e.target.files[0])} />
          <span className="hint">{commentCount}</span>
        </div>
      </fieldset>
      <details>
        <summary>Advanced: subtitles instead of speech recognition</summary>
        <label>
          Subtitle file (.srt / .vtt)
          <input type="file" accept=".srt,.vtt" onChange={(e) => setSubtitles(e.target.files?.[0] ?? null)} />
        </label>
      </details>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!!progress}>
        {progress ?? 'Analyze video'}
      </button>
    </form>
  );
}
