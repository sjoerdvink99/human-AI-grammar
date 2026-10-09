// Process 2 UI: camera_stream sampled in a loop; shows scene_observation, alignment and alert.
import { useEffect, useRef, useState } from 'react';
import type { ObserveResult, RecipeKnowledge } from '../../../shared/types';
import { api } from '../api';
import { captureFrame } from '../media/keyframes';
import { speak } from '../speech';

const STATUS_LABEL: Record<string, string> = {
  on_track: 'On track', deviation: 'Deviation', ahead: 'Ahead', behind: 'Behind', unclear: 'Unclear',
};

export function CameraPanel({ sessionId, knowledge, onResult }: {
  sessionId: string;
  knowledge: RecipeKnowledge;
  onResult: (r: ObserveResult) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [source, setSource] = useState<'none' | 'webcam' | 'file'>('none');
  const [watching, setWatching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pauseSeconds, setPauseSeconds] = useState(4);
  const [last, setLast] = useState<ObserveResult | null>(null);
  const [lastMs, setLastMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watchingRef = useRef(false);
  watchingRef.current = watching;
  const pauseRef = useRef(pauseSeconds);
  pauseRef.current = pauseSeconds;

  async function useWebcam() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
      video.current!.srcObject = stream;
      video.current!.src = '';
      await video.current!.play();
      setSource('webcam');
      setError(null);
    } catch (e) { setError(`Camera unavailable: ${(e as Error).message}`); }
  }

  function useFile(f: File) {
    const v = video.current!;
    (v.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    v.srcObject = null;
    v.src = URL.createObjectURL(f);
    v.loop = true;
    v.muted = true;
    v.play();
    setSource('file');
  }

  async function cycle() {
    const v = video.current;
    if (!v || !v.videoWidth) throw new Error('No camera image yet');
    setBusy(true);
    const t0 = performance.now();
    try {
      const frame = await captureFrame(v);
      const r = await api.observe(sessionId, frame);
      setLast(r);
      setLastMs(performance.now() - t0);
      onResult(r);
      if (r.alert) speak(r.alert, { interrupt: false }); // tool_4 translate → alert_audio
      setError(null);
    } finally {
      setBusy(false);
    }
  }

  // the monitoring loop: one cycle at a time, then a pause
  useEffect(() => {
    if (!watching) return;
    let cancelled = false;
    (async () => {
      while (!cancelled && watchingRef.current) {
        try { await cycle(); } catch (e) { setError((e as Error).message); }
        await new Promise((r) => setTimeout(r, pauseRef.current * 1000));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watching, sessionId]);

  useEffect(() => () => {
    (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  }, []);

  const seg = knowledge.segments.find((s) => s.id === last?.alignment.matched_segment_id);

  return (
    <section className="card camera">
      <h3>Camera <span className="tag">camera_stream_1</span></h3>
      <div className="camera-view">
        <video ref={video} playsInline muted />
        {source === 'none' && <div className="camera-empty">No camera source</div>}
        {busy && <div className="camera-busy">observing…</div>}
      </div>
      <div className="row">
        <button onClick={useWebcam}>Use webcam</button>
        <label className="button">
          Use video file as camera
          <input type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && useFile(e.target.files[0])} />
        </label>
      </div>
      <div className="row">
        <button className={watching ? 'danger' : 'primary'} disabled={source === 'none'} onClick={() => setWatching((w) => !w)}>
          {watching ? 'Stop watching' : 'Start watching'}
        </button>
        <button disabled={source === 'none' || busy || watching} onClick={() => cycle().catch((e) => setError(e.message))}>Observe once</button>
        <label className="small muted">pause <input type="number" min={0} max={60} value={pauseSeconds} onChange={(e) => setPauseSeconds(Number(e.target.value))} style={{ width: 48 }} /> s</label>
      </div>
      {error && <p className="error">{error}</p>}
      {last && (
        <div className="observation">
          <div className="obs-head">
            <span className={`status status-${last.alignment.status}`}>{STATUS_LABEL[last.alignment.status]}</span>
            {seg && <span className="muted small">segment {seg.id}</span>}
            {lastMs && <span className="muted small">{(lastMs / 1000).toFixed(1)} s</span>}
          </div>
          <p><span className="tag">scene_observation_1</span> {last.scene_observation}</p>
          {last.alignment.issues.length > 0 && (
            <ul className="issues">{last.alignment.issues.map((i, k) => <li key={k}>{i}</li>)}</ul>
          )}
          <details><summary className="small muted">why (alignment_1)</summary><p className="small">{last.alignment.rationale}</p></details>
          {last.alert && <div className="alert">🔔 {last.alert}</div>}
        </div>
      )}
    </section>
  );
}
