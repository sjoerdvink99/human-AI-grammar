// P1 — Create and position 3D sketches.
import { useEffect, useState } from 'react';
import { useApp } from '../store';

const COLORS = ['#1d1d1f', '#c0392b', '#2471a3', '#1e8449', '#b9770e', '#ffffff'];

export function SketchPanel() {
  const app = useApp();
  const [color, setColor] = useState('#1d1d1f');
  const [width, setWidth] = useState(2);
  const [size, setSize] = useState({ w: 6, h: 4 });
  useEffect(() => app.engine?.setBrush(color, width / 100), [app.engine, color, width]);

  const sel = app.scene.canvases.find((c) => c.id === app.selectedCanvas);

  return (
    <div className="stack">
      <section>
        <h3>1 · Canvases <small>[human generate]</small></h3>
        <div className="row">
          <label>W <input type="number" min={1} max={30} value={size.w} onChange={(e) => setSize({ ...size, w: +e.target.value })} /></label>
          <label>H <input type="number" min={1} max={30} value={size.h} onChange={(e) => setSize({ ...size, h: +e.target.value })} /></label>
          <span className="muted">m</span>
        </div>
        <div className="row wrap">
          <button onClick={() => app.addCanvas('front', { width: size.w, height: size.h })}>+ Facing camera</button>
          <button onClick={() => app.addCanvas('wall', { width: size.w, height: size.h })}>+ Back wall</button>
          <button onClick={() => app.addCanvas('floor', { width: size.w, height: size.h })}>+ Floor</button>
        </div>
        <ul className="list">
          {app.scene.canvases.map((c) => (
            <li key={c.id} className={c.id === app.selectedCanvas ? 'on' : ''} onClick={() => app.setSelectedCanvas(c.id)}>
              <input
                className="inline"
                value={c.name}
                onChange={(e) => app.updateScene((s) => ({ ...s, canvases: s.canvases.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)) }))}
              />
              <span className="muted">{c.strokes.length} strokes{c.paint ? ' · image' : ''}</span>
              <button
                className="icon"
                title="Delete canvas"
                onClick={(e) => {
                  e.stopPropagation();
                  app.updateScene((s) => ({ ...s, canvases: s.canvases.filter((x) => x.id !== c.id) }));
                }}
              >
                ✕
              </button>
            </li>
          ))}
          {!app.scene.canvases.length && <li className="muted">No canvases yet — add one above.</li>}
        </ul>
        {sel && (
          <div className="row wrap">
            <button onClick={() => app.updateScene((s) => ({ ...s, canvases: s.canvases.map((x) => (x.id === sel.id ? { ...x, strokes: [] } : x)) }))}>Clear strokes</button>
            <button disabled={!sel.paint} onClick={() => app.updateScene((s) => ({ ...s, canvases: s.canvases.map((x) => (x.id === sel.id ? { ...x, paint: null } : x)) }))}>
              Clear image
            </button>
          </div>
        )}
      </section>

      <section>
        <h3>2 · Draw <small>[human generate]</small></h3>
        <button className={app.mode === 'draw' ? 'primary on' : 'primary'} onClick={() => app.setMode('draw')}>
          ✏️ Draw mode
        </button>
        <div className="row">
          {COLORS.map((c) => (
            <button key={c} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
        <label className="row">
          Width <input type="range" min={0.5} max={10} step={0.5} value={width} onChange={(e) => setWidth(+e.target.value)} /> {width} cm
        </label>
      </section>

      <section>
        <h3>3 · Re-project strokes <small>[human select] → [tool translate]</small></h3>
        <p className="muted">Select strokes, then pick a destination plane. Strokes are projected along rays from the current viewpoint, so they look unchanged from here.</p>
        <div className="row wrap">
          <button className={app.mode === 'select' ? 'on' : ''} onClick={() => app.setMode('select')}>
            ⬚ Select strokes
          </button>
          <button
            disabled={!sel?.strokes.length}
            onClick={() => app.setSelectedStrokes(sel!.strokes.map((s) => ({ canvasId: sel!.id, strokeId: s.id })))}
          >
            All on selected canvas
          </button>
        </div>
        <div className="muted">{app.selectedStrokes.length} stroke(s) selected</div>
        <button className="primary" disabled={!app.selectedStrokes.length || app.scene.canvases.length < 2} onClick={() => app.startPick({ kind: 'strokes', strokes: app.selectedStrokes })}>
          Project selected strokes onto plane…
        </button>
      </section>
    </div>
  );
}
