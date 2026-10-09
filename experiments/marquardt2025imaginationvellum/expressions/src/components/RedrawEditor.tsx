// P10: human modify (draw over generated_sketch) → redraw_request → model_1 modify~ → generated_sketch (loop)
import { useRef, useState } from 'react';
import { revertVersion, setState, useStore } from '../store.ts';
import { innerSvg, viewBoxOf } from '../svgutil.ts';
import { pointsToPath } from '../geometry.ts';
import { runRedraw } from '../actions.ts';
import type { Point } from '../types.ts';

export function RedrawEditor() {
  const id = useStore((s) => s.redrawTarget);
  const sketch = useStore((s) => s.board.sketches.find((k) => k.id === s.redrawTarget));
  const svgs = useStore((s) => s.svgs);
  const [overlay, setOverlay] = useState<Point[][]>([]);
  const [cur, setCur] = useState<Point[] | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  if (!id || !sketch?.svgId) return null;
  const svg = svgs[sketch.svgId];
  const vb = viewBoxOf(svg);
  const sw = Math.max(vb[2], vb[3]) / 128;

  const toLocal = (e: React.PointerEvent): Point => {
    const pt = ref.current!.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = ref.current!.getScreenCTM()!.inverse();
    const p = pt.matrixTransform(m);
    return { x: +p.x.toFixed(1), y: +p.y.toFixed(1) };
  };
  const close = () => { setOverlay([]); setState({ redrawTarget: null }); };
  const submit = async () => {
    const edits = overlay;
    setOverlay([]);
    await runRedraw(id, edits);
  };

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal">
        <h3>Edit & redraw</h3>
        <p className="muted small">Draw your changes in blue over the sketch, then let the model redraw it. Repeat as often as you like; earlier rounds are kept as versions.</p>
        <svg ref={ref} className="redraw-canvas" viewBox={vb.join(' ')}
          onPointerDown={(e) => { if (sketch.pending) return; ref.current!.setPointerCapture(e.pointerId); setCur([toLocal(e)]); }}
          onPointerMove={(e) => cur && setCur([...cur, toLocal(e)])}
          onPointerUp={() => { if (cur && cur.length > 1) setOverlay([...overlay, cur]); setCur(null); }}>
          <g opacity={sketch.pending ? 0.35 : 1} dangerouslySetInnerHTML={{ __html: innerSvg(svg) }} />
          {[...overlay, ...(cur ? [cur] : [])].map((pts, k) => (
            <path key={k} d={pointsToPath(pts)} fill="none" stroke="#1e6bff" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </svg>
        {sketch.pending && <div className="pending-banner">model is redrawing…</div>}
        {sketch.error && <p className="error small">{sketch.error}</p>}
        {sketch.versions.length > 0 && (
          <div className="versions">
            <span className="small muted">rounds:</span>
            {sketch.versions.map((v) => svgs[v] && (
              <button key={v} title="restore" onClick={() => revertVersion(sketch.id, v)}>
                <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs[v])}`} alt="earlier round" />
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <button className="primary" disabled={!overlay.length || sketch.pending} onClick={submit}>
            {sketch.versions.length ? 'Redraw again' : 'Redraw'}
          </button>
          <button disabled={!overlay.length} onClick={() => setOverlay(overlay.slice(0, -1))}>Undo stroke</button>
          <button disabled={!overlay.length} onClick={() => setOverlay([])}>Clear edits</button>
          <button onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}
