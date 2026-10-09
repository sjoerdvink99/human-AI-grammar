// Process 19: r1_3 -> [human specify] r41* keyframes -> [tool translate] r42 path -> [tool execute] r43 animation
import { useEffect, useState } from 'react';
import type { Camera, Keyframe } from '../../../shared/types';
import { executePath, keyframesToPath, MAX_FRAMES } from '../../../shared/animate';
import { useStudio } from '../store';
import { ImageView, Section } from '../ui';

export function AnimatePanel() {
  const s = useStudio();
  const [keys, setKeys] = useState<Keyframe[]>([]); // r41*
  const [path, setPath] = useState<Camera[] | null>(null); // r42
  const [frames, setFrames] = useState<string[] | null>(null); // r43
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing || !frames) return;
    const t = setInterval(() => setI((n) => (n + 1) % frames.length), 1000 / 12);
    return () => clearInterval(t);
  }, [playing, frames]);

  const addCurrent = () => setKeys([...keys, { azimuth: Math.round(s.camera.azimuth), elevation: Math.round(s.camera.elevation), distance: +s.camera.distance.toFixed(1), frames: 24 }]);
  const edit = (n: number, k: keyof Keyframe, v: number) => Number.isFinite(v) && setKeys(keys.map((x, j) => (j === n ? { ...x, [k]: v } : x)));

  function render() {
    const p = keyframesToPath(keys, s.camera); // [tool translate]
    setPath(p);
    setFrames(executePath(s.scene, p)); // [tool execute]
    setI(0);
    setPlaying(true);
  }

  return (
    <div className="panel">
      <div className="row">
        <Section title="Camera keyframes" rep="r41*">
          <table className="keys">
            <thead>
              <tr><th>#</th><th>azimuth</th><th>elevation</th><th>distance</th><th>frames →</th><th /></tr>
            </thead>
            <tbody>
              {keys.map((k, n) => (
                <tr key={n}>
                  <td>{n + 1}</td>
                  {(['azimuth', 'elevation', 'distance', 'frames'] as const).map((f) => (
                    <td key={f}><input type="number" value={k[f]} onChange={(e) => edit(n, f, parseFloat(e.target.value))} /></td>
                  ))}
                  <td><button className="link" onClick={() => setKeys(keys.filter((_, j) => j !== n))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row small">
            <button onClick={addCurrent}>Add current camera</button>
            <button onClick={() => setKeys([0, 90, 180, 270, 360].map((d) => ({ azimuth: s.camera.azimuth + d, elevation: Math.round(s.camera.elevation), distance: +s.camera.distance.toFixed(1), frames: 12 })))}>Turntable preset</button>
            <button className="primary" disabled={!keys.length} onClick={render}>Render animation</button>
          </div>
          {path && <small className="muted">Camera path <code className="rep">r42</code>: {path.length} cameras (max {MAX_FRAMES}).</small>}
        </Section>
        {frames && frames.length > 0 && (
          <Section title="Animation" rep="r43">
            <ImageView svg={frames[Math.min(i, frames.length - 1)]} className="medium" />
            <div className="row small">
              <button onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
              <input type="range" min={0} max={frames.length - 1} value={i} onChange={(e) => { setPlaying(false); setI(+e.target.value); }} />
              <span>{i + 1}/{frames.length}</span>
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}
