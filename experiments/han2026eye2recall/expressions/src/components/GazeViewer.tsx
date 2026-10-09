// Process 1 (continued): photo_1 + gaze_mapping_1 → [tool_1 extract] → gaze_samples_1*
//   → [tool_2 extract] → rois_1* → [tool_2 translate] → heatmap_1
import { useEffect, useRef, useState } from 'react';
import type { GazeMapping, GazeSample, Photo, Roi } from '../types';
import { makeSmoother, toGaze, tracker } from '../gaze/tracker';
import { extractRois } from '../gaze/rois';
import { renderHeatmap } from '../gaze/heatmap';

export interface ViewResult {
  gazeSamples: GazeSample[];
  rois: Roi[];
  heatmap: string;
}

export function GazeViewer(props: {
  photo: Photo;
  mapping: GazeMapping;
  seconds: number;
  showGazeDot: boolean;
  onDone: (r: ViewResult) => void;
  onRecalibrate: () => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [phase, setPhase] = useState<'ready' | 'viewing' | 'processing' | 'too-few'>('ready');
  const [remaining, setRemaining] = useState(props.seconds);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const samples = useRef<GazeSample[]>([]);

  // the viewing starts on its own after a short get-ready countdown
  const [getReady, setGetReady] = useState(3);
  useEffect(() => {
    if (phase !== 'ready') return;
    let n = 3;
    setGetReady(n);
    const id = setInterval(() => {
      n -= 1;
      setGetReady(n);
      if (n <= 0) {
        clearInterval(id);
        setPhase('viewing');
      }
    }, 1000);
    return () => clearInterval(id);
  }, [phase, props.photo.id]);

  useEffect(() => {
    if (phase !== 'viewing') return;
    samples.current = [];
    const smooth = makeSmoother(props.mapping.source === 'mouse' ? 1 : 0.35);
    const start = performance.now();
    const record = (features: number[], t: number) => {
      const g = smooth(toGaze(props.mapping, features)); // viewport-normalized
      const px = g.x * window.innerWidth;
      const py = g.y * window.innerHeight;
      setDot({ x: px, y: py });
      const r = imgRef.current?.getBoundingClientRect();
      if (!r) return;
      samples.current.push({ t: t - start, x: (px - r.left) / r.width, y: (py - r.top) / r.height });
    };
    const unsub = tracker.subscribe(record);
    // the mouse only emits on movement; keep sampling a resting pointer
    const poll =
      props.mapping.source === 'mouse'
        ? setInterval(() => {
            const f = tracker.latest();
            if (f) record(f, performance.now());
          }, 33)
        : undefined;
    const tick = setInterval(() => {
      const left = props.seconds - (performance.now() - start) / 1000;
      setRemaining(Math.max(0, Math.ceil(left)));
      if (left <= 0) {
        clearInterval(tick);
        unsub();
        if (poll) clearInterval(poll);
        finish();
      }
    }, 100);
    return () => {
      clearInterval(tick);
      if (poll) clearInterval(poll);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function finish() {
    setPhase('processing');
    const gazeSamples = samples.current.sort((a, b) => a.t - b.t);
    const inside = gazeSamples.filter((s) => s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1);
    if (inside.length < 10) {
      setPhase('too-few');
      return;
    }
    const rois = extractRois(gazeSamples); // tool_2 extract
    const heatmap = await renderHeatmap(props.photo, gazeSamples); // tool_2 translate
    props.onDone({ gazeSamples, rois, heatmap });
  }

  return (
    <div className="viewer">
      <img ref={imgRef} src={props.photo.dataUrl} alt={props.photo.name} className={phase === 'ready' ? 'dim' : ''} />
      {phase === 'ready' && (
        <div className="overlay-card">
          <p>Look at the photo for {props.seconds} seconds, wherever your eyes want to go.</p>
          <p className="big-number">{getReady}</p>
          <div className="row">
            <button onClick={props.onRecalibrate}>Recalibrate first</button>
          </div>
        </div>
      )}
      {phase === 'viewing' && <div className="countdown">{remaining}</div>}
      {phase === 'viewing' && props.showGazeDot && dot && <div className="gaze-dot" style={{ left: dot.x, top: dot.y }} />}
      {phase === 'processing' && <div className="overlay-card">Working out where you looked…</div>}
      {phase === 'too-few' && (
        <div className="overlay-card">
          <p className="warn">Hardly any gaze landed on the photo. Check that your face is visible, or recalibrate.</p>
          <div className="row">
            <button className="primary" onClick={() => setPhase('viewing')}>
              Look again
            </button>
            <button onClick={props.onRecalibrate}>Recalibrate</button>
          </div>
        </div>
      )}
    </div>
  );
}
