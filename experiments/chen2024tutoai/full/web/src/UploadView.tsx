// Starting state of processes 1 and 2: (video_1: artifact visual) + (transcript_1: artifact language)
import { useState } from 'react';
import { getState, setState, useAppState } from './store';
import { parseTranscript, formatTime } from './lib/transcript';
import { runExtraction } from './pipeline';
import type { TranscriptSegment } from './types';

function probeVideo(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = async () => {
      // MediaRecorder webm files report Infinity until seeked to the end
      if (!Number.isFinite(v.duration)) {
        v.currentTime = 1e9;
        await new Promise((r) => (v.ondurationchange = r));
      }
      res({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
    };
    v.onerror = () => rej(new Error('This browser cannot decode the video file.'));
    v.src = url;
  });
}

export function UploadView() {
  const s = useAppState();
  const [raw, setRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<TranscriptSegment[]>(s.transcript_1);

  async function setVideo(file: File | Blob, name: string) {
    setError(null);
    const url = URL.createObjectURL(file);
    try {
      const meta = await probeVideo(url);
      setState({ video_1: { name, url, ...meta }, videoFile: file instanceof File ? file : new File([file], name), title: getState().title || name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ') });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function setTranscriptText(text: string) {
    setRaw(text);
    try {
      const segs = text.trim() ? parseTranscript(text) : [];
      setPreview(segs);
      setState({ transcript_1: segs });
      setError(null);
    } catch (e) {
      setPreview([]);
      setState({ transcript_1: [] });
      setError((e as Error).message);
    }
  }

  async function loadSample() {
    const [v, t] = await Promise.all([fetch('/samples/pancakes.webm'), fetch('/samples/pancakes.srt')]);
    if (!v.ok || !t.ok) { setError('Sample not found. Run `npm run make-sample` first.'); return; }
    setState({ title: 'Fluffy pancakes' });
    await setVideo(await v.blob(), 'pancakes.webm');
    setTranscriptText(await t.text());
  }

  const ready = !!s.video_1 && s.transcript_1.length > 0;
  return (
    <main className="upload">
      <section className="card">
        <h2>Instructional video</h2>
        <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && setVideo(e.target.files[0], e.target.files[0].name)} />
        {s.video_1 && (
          <>
            <video src={s.video_1.url} controls className="preview" />
            <p className="muted">{s.video_1.name} · {formatTime(s.video_1.duration)} · {s.video_1.width}×{s.video_1.height}</p>
          </>
        )}
        <label>Tutorial title <input value={s.title} onChange={(e) => setState({ title: e.target.value })} placeholder="e.g. Fluffy pancakes" /></label>
        <p><button className="link" onClick={loadSample}>Load the sample video & transcript</button></p>
      </section>
      <section className="card">
        <h2>Timestamped transcript</h2>
        <p className="muted">SRT, WebVTT, JSON <code>[{'{start,end,text}'}]</code>, or lines like <code>[0:12] text</code>.</p>
        <input type="file" accept=".srt,.vtt,.txt,.json" onChange={async (e) => e.target.files?.[0] && setTranscriptText(await e.target.files[0].text())} />
        <textarea rows={10} value={raw} onChange={(e) => setTranscriptText(e.target.value)} placeholder="…or paste it here" />
        {preview.length > 0 && (
          <div className="transcript-preview">
            {preview.slice(0, 200).map((seg, i) => (
              <div key={i}><span className="ts">{formatTime(seg.start)}</span> {seg.text}</div>
            ))}
          </div>
        )}
        <p className="muted">{preview.length} segments</p>
      </section>
      <div className="actions">
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={!ready} onClick={() => runExtraction()}>
          Extract tutorial components with AI →
        </button>
      </div>
    </main>
  );
}
