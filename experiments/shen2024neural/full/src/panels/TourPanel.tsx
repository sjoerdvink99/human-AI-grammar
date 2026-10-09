// P19 — Create a camera tour: bookmarks → camera_path → animated, recorded tour.
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store';
import { buildCameraPath, samplePath, type CameraPath } from '../workflows';

export function TourPanel() {
  const app = useApp();
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [path, setPath] = useState<CameraPath | null>(null);
  const [secs, setSecs] = useState(2.5);
  const [playing, setPlaying] = useState(false);
  const [video, setVideo] = useState<string | null>(null);
  const stop = useRef(false);

  useEffect(() => () => app.engine?.setPath(null), [app.engine]);
  useEffect(() => {
    setPath(null);
    app.engine?.setPath(null);
  }, [app.bookmarks, app.engine]);

  const add = () => {
    const e = app.engine!;
    const snap = e.snapshot();
    const r = e.renderImage({ maxWidth: 200 });
    setThumbs((t) => ({ ...t, [app.bookmarks.length]: r.dataUrl }));
    app.setBookmarks([...app.bookmarks, snap]);
  };
  const remove = (i: number) => {
    app.setBookmarks(app.bookmarks.filter((_, k) => k !== i));
    setThumbs({});
  };
  const move = (i: number, d: number) => {
    const b = [...app.bookmarks];
    const j = i + d;
    if (j < 0 || j >= b.length) return;
    [b[i], b[j]] = [b[j], b[i]];
    setThumbs((t) => ({ ...t, [i]: t[j], [j]: t[i] }));
    app.setBookmarks(b);
  };

  const build = () => {
    try {
      const p = buildCameraPath(app.bookmarks); // [tool translate]
      setPath(p);
      app.engine?.setPath(p.points);
    } catch (e: any) {
      app.notify(e.message);
    }
  };

  /** [tool execute]: navigate the camera along the path and record the canvas to a video (tour). */
  const play = async (record: boolean) => {
    const e = app.engine!;
    if (!path) return;
    const total = secs * 1000 * (app.bookmarks.length - 1);
    const canvas = e.canvasEl();
    let rec: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    e.setPath(null);
    if (record && 'MediaRecorder' in window) {
      const mime = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      rec = new MediaRecorder(canvas.captureStream(30), mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      rec.start();
    }
    setPlaying(true);
    stop.current = false;
    e.animating = true;
    e.controls.enabled = false;
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / total);
        const { pos, q } = samplePath(path, t);
        e.setPose(pos, q);
        if (t < 1 && !stop.current) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    e.animating = false;
    e.controls.enabled = true;
    e.restore({ ...app.bookmarks[app.bookmarks.length - 1], position: e.camera.position.toArray() as any, quaternion: e.camera.quaternion.toArray() as any });
    e.setPath(path.points);
    setPlaying(false);
    if (rec) {
      await new Promise<void>((r) => {
        rec!.onstop = () => r();
        rec!.stop();
      });
      if (video) URL.revokeObjectURL(video);
      setVideo(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })));
    }
  };

  return (
    <div className="stack">
      <section>
        <h3>Camera bookmarks <small>P19 · [human specify]</small></h3>
        <button onClick={add}>🔖 Bookmark current view</button>
        <ol className="bookmarks">
          {app.bookmarks.map((b, i) => (
            <li key={i}>
              {thumbs[i] ? <img src={thumbs[i]} /> : <span className="thumb-ph">#{i + 1}</span>}
              <span className="muted">
                [{b.position.map((v) => v.toFixed(1)).join(', ')}]
              </span>
              <span className="row">
                <button className="icon" onClick={() => app.engine?.restore(b)} title="Go to view">
                  👁
                </button>
                <button className="icon" onClick={() => move(i, -1)}>↑</button>
                <button className="icon" onClick={() => move(i, 1)}>↓</button>
                <button className="icon" onClick={() => remove(i)}>✕</button>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3>Camera path <small>[tool translate]</small></h3>
        <button disabled={app.bookmarks.length < 2} onClick={build}>
          Build interpolated path
        </button>
        {path && <div className="muted">camera_path: Catmull-Rom through {app.bookmarks.length} viewpoints, slerped orientation.</div>}
      </section>
      <section>
        <h3>Tour <small>[tool execute]</small></h3>
        <label className="row">
          Seconds between bookmarks <input type="number" min={0.5} max={20} step={0.5} value={secs} onChange={(e) => setSecs(+e.target.value)} />
        </label>
        <div className="row">
          <button className="primary" disabled={!path || playing} onClick={() => play(true)}>
            ▶ Play & record tour
          </button>
          <button disabled={!path || playing} onClick={() => play(false)}>
            Preview
          </button>
          {playing && <button onClick={() => (stop.current = true)}>■ Stop</button>}
        </div>
        {video && (
          <>
            <video className="preview" src={video} controls />
            <a className="btn" href={video} download="tour.webm">
              ⤓ Download tour
            </a>
          </>
        )}
      </section>
    </div>
  );
}
