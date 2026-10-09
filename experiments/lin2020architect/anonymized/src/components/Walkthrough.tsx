// Process 3.
//  [tool_4 translate] r2 + r1 -> r9 (3D view) + r10 (scene record)
//  [human_2 interact] sketch over the view -> r11
//  [model_2 extract]  -> r12 screen targets
//  [tool_1 translate] -> r13 floor targets
//  [tool_4 execute]   -> camera moves, r9 + r10 update; loop back for the next sketch
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Camera, FloorTarget, Point, Room, SceneRecord, ScreenTarget, Sketch } from '../types';
import { buildScene, defaultCamera, executeCameraPath, sceneRecord } from '../tools/runtime';
import { cameraBasis, FOV_DEG, translateTargets } from '../tools/geometry';

const VIEW = { width: 760, height: 470 };

export default function Walkthrough({ room }: { room: Room }) {
  const { layout, assets, render } = room;
  const host = useRef<HTMLDivElement>(null);
  const sketchCanvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<THREE.WebGLRenderer | null>(null);
  const cam3 = useRef(new THREE.PerspectiveCamera(FOV_DEG, VIEW.width / VIEW.height, 5, 5000));

  // [tool_4 translate]
  const scene = useMemo(() => buildScene(layout, assets, render), [layout, assets, render]);
  const [camera, setCamera] = useState<Camera>(() => defaultCamera(layout));
  const [log, setLog] = useState<string[]>([]);
  const record: SceneRecord = useMemo(() => sceneRecord(layout, assets, camera, VIEW, log), [layout, assets, camera, log]); // r10

  const [sketch, setSketch] = useState<Sketch | null>(null); // r11
  const [screenTargets, setScreenTargets] = useState<ScreenTarget[]>([]); // r12
  const [floorTargets, setFloorTargets] = useState<FloorTarget[]>([]); // r13
  const [busy, setBusy] = useState<'' | 'model' | 'moving'>('');
  const [error, setError] = useState('');
  const [interpretation, setInterpretation] = useState('');
  const drawing = useRef<Sketch | null>(null);

  useEffect(() => {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setSize(VIEW.width, VIEW.height);
    host.current!.prepend(r.domElement);
    renderer.current = r;
    return () => { r.dispose(); r.domElement.remove(); };
  }, []);

  // draw r9 whenever the scene or camera changes
  useEffect(() => {
    const c = cam3.current;
    const { f, pos } = cameraBasis(camera);
    c.position.set(...pos);
    c.lookAt(pos[0] + f[0], pos[1] + f[1], pos[2] + f[2]);
    renderer.current?.render(scene, c);
  }, [scene, camera]);

  // overlay: sketch (r11), screen targets (r12)
  useEffect(() => {
    const ctx = sketchCanvas.current!.getContext('2d')!;
    ctx.clearRect(0, 0, VIEW.width, VIEW.height);
    const s = drawing.current ?? sketch;
    if (s && s.points.length) {
      ctx.strokeStyle = '#ff3d7f'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    }
    screenTargets.forEach((t, i) => {
      ctx.fillStyle = t.kind === 'look' ? '#ffb000' : '#1d6fd6';
      ctx.beginPath(); ctx.arc(t.x, t.y, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(t.kind === 'look' ? '👁' : String(i + 1), t.x, t.y + 4);
    });
  });

  const pos = (e: React.PointerEvent): Point & { t: number } => {
    const r = sketchCanvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: Date.now() };
  };
  const [, force] = useState(0);

  // [human_2 interact]
  const onDown = (e: React.PointerEvent) => {
    if (busy) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = { points: [pos(e)] };
    setScreenTargets([]); setFloorTargets([]); setError(''); setInterpretation('');
  };
  const onMove = (e: React.PointerEvent) => { if (drawing.current) { drawing.current.points.push(pos(e)); force((n) => n + 1); } };
  const onUp = () => {
    const s = drawing.current;
    drawing.current = null;
    if (!s) return;
    setSketch(s);
    run(s);
  };

  async function run(s: Sketch) {
    setBusy('model');
    try {
      // [model_2 extract]
      const view = renderer.current!.domElement.toDataURL('image/png');
      const res = await fetch('/api/extract-targets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ view, record, sketch: s }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setScreenTargets(body.targets);
      setInterpretation(body.interpretation);
      // [tool_1 translate]
      const centres = Object.fromEntries(layout.items.map((i) => [i.id, { x: i.x, y: i.y }]));
      const ft = translateTargets(body.targets, camera, VIEW, layout, centres);
      setFloorTargets(ft);
      // [tool_4 execute]
      setBusy('moving');
      const { frames, summary } = executeCameraPath(camera, ft);
      await animate(frames);
      setLog((l) => [...l.slice(-19), `${body.interpretation || 'gesture'} — ${summary}`]);
      setSketch(null); setScreenTargets([]);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(''); }
  }

  function animate(frames: Camera[]) {
    return new Promise<void>((resolve) => {
      let i = 0;
      const step = () => {
        setCamera(frames[i]);
        i += 1;
        if (i < frames.length) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  const s = 200 / Math.max(layout.room.width, layout.room.depth);
  return (
    <div className="walk">
      <section>
        <div className="toolbar">
          <span className="hint">Sketch on the view: draw a path along the floor, or circle a piece to go and look at it.</span>
          <button onClick={() => { setCamera(defaultCamera(layout)); setLog([]); }} disabled={!!busy}>Reset view</button>
        </div>
        <div className="view3d" ref={host} style={{ width: VIEW.width, height: VIEW.height }}>
          <canvas ref={sketchCanvas} width={VIEW.width} height={VIEW.height}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} className={busy ? 'busy' : ''} />
          {busy && <div className="status">{busy === 'model' ? 'Interpreting sketch…' : 'Moving…'}</div>}
        </div>
        {error && <p className="error">{error} <button onClick={() => sketch && run(sketch)}>Retry</button></p>}
        {interpretation && <p className="muted">Model: {interpretation}</p>}
      </section>
      <aside>
        <div className="panel">
          <h2>Plan</h2>
          <div className="minimap" style={{ width: layout.room.width * s, height: layout.room.depth * s }}>
            <img src={render} alt="room plan" />
            <svg width={layout.room.width * s} height={layout.room.depth * s}>
              {floorTargets.length > 0 && (
                <polyline fill="none" stroke="#1d6fd6" strokeWidth={2} strokeDasharray="4 3"
                  points={[camera, ...floorTargets.filter((t) => t.kind === 'waypoint')].map((p) => `${p.x * s},${p.y * s}`).join(' ')} />
              )}
              {floorTargets.map((t, i) => <circle key={i} cx={t.x * s} cy={t.y * s} r={4} fill={t.kind === 'look' ? '#ffb000' : '#1d6fd6'} />)}
              <g transform={`translate(${camera.x * s},${camera.y * s}) rotate(${(camera.yaw * 180) / Math.PI})`}>
                <path d="M 0 0 L 22 -12 L 22 12 Z" fill="#ff3d7f55" />
                <circle r={5} fill="#ff3d7f" />
              </g>
            </svg>
          </div>
        </div>
        <div className="panel">
          <h2>Scene record</h2>
          <p className="mono">camera ({Math.round(camera.x)}, {Math.round(camera.y)}) · heading {Math.round(((camera.yaw * 180) / Math.PI + 450) % 360)}°</p>
          <p className="muted">In view: {record.objects.filter((o) => o.screenBox).map((o) => o.name).join(', ') || 'nothing'}</p>
          <ol className="log">{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
        </div>
      </aside>
    </div>
  );
}
