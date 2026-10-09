// Process 10: [human modify] the image (r7_1 → r7_2, annotations drawn on it) → [tool compose] r42 →
// [model_1 modify]~ → back to r7 (a new version). "Refine again" repeats; all versions stay browsable.
// Process 14: [model_3 extract] r7 → r51 caption.
import { useRef, useState } from 'react';
import type { ImageElement, Point, Stroke } from '../types.ts';
import { svgToDataUrl, viewBoxOf } from '../svg.ts';
import { composeRefineRequest, currentSrc } from '../tools.ts';
import { modifyImage } from '../api.ts';
import { strokePath } from './BoardCanvas.tsx';

interface Props {
  el: ImageElement;
  onNewVersion: (svg: string) => void;
  onPickVersion: (index: number) => void;
  onClose: () => void;
}

export function RefineDialog({ el, onNewVersion, onPickVersion, onClose }: Props) {
  const vb = viewBoxOf(currentSrc(el), el.w, el.h);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [notes, setNotes] = useState<{ at: Point; text: string }[]>([]);
  const [live, setLive] = useState<Stroke | null>(null);
  const [tool, setTool] = useState<'pen' | 'note'>('pen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rounds, setRounds] = useState(0);
  const ref = useRef<SVGSVGElement>(null);

  const pt = (ev: React.PointerEvent): Point => {
    const svg = ref.current!; const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    const r = p.matrixTransform(svg.getScreenCTM()!.inverse()); return { x: r.x, y: r.y };
  };
  const down = (ev: React.PointerEvent) => {
    if (busy) return;
    if (tool === 'note') {
      const text = window.prompt('Note text (what should change here?)');
      if (text?.trim()) setNotes([...notes, { at: pt(ev), text: text.trim() }]);
      return;
    }
    (ev.target as Element).setPointerCapture?.(ev.pointerId); setLive([pt(ev)]);
  };
  const move = (ev: React.PointerEvent) => live && setLive([...live, pt(ev)]);
  const up = () => { if (live && live.length > 1) setStrokes([...strokes, live]); setLive(null); };

  const annotated = strokes.length > 0 || notes.length > 0;
  const send = async () => {
    setBusy(true); setError('');
    try {
      const svg = await modifyImage(composeRefineRequest(el, strokes, notes)); // r42 → r7
      onNewVersion(svg);
      setStrokes([]); setNotes([]); setRounds((n) => n + 1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const fs = Math.max(12, vb.w / 40);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal wide">
        <header>
          <h3>Refine image <span className="muted">(process 10 — draw on the image, then send)</span></h3>
          <button className="icon" onClick={onClose} disabled={busy}>×</button>
        </header>
        <div className="refine-body">
          <div className="refine-stage">
            <svg ref={ref} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className="refine-svg" onPointerDown={down} onPointerMove={move} onPointerUp={up} style={{ cursor: tool === 'pen' ? 'crosshair' : 'copy' }}>
              <image href={svgToDataUrl(currentSrc(el))} x={vb.x} y={vb.y} width={vb.w} height={vb.h} preserveAspectRatio="none" />
              {[...strokes, ...(live ? [live] : [])].map((s, i) => <path key={i} d={strokePath(s)} stroke="#ef4444" strokeWidth={Math.max(2, vb.w / 150)} fill="none" strokeLinecap="round" />)}
              {notes.map((n, i) => (
                <g key={i}>
                  <circle cx={n.at.x} cy={n.at.y} r={fs / 3} fill="#ef4444" />
                  <text x={n.at.x + fs / 2} y={n.at.y + fs / 3} fontSize={fs} fill="#ef4444" stroke="#fff" strokeWidth={fs / 8} paintOrder="stroke">{n.text}</text>
                </g>
              ))}
            </svg>
            {busy && <div className="stage-busy">model_1 is applying your marks…</div>}
          </div>
          <aside>
            <div className="row">
              <button className={tool === 'pen' ? 'active' : ''} onClick={() => setTool('pen')}>Pen</button>
              <button className={tool === 'note' ? 'active' : ''} onClick={() => setTool('note')}>Note</button>
              <button onClick={() => { setStrokes([]); setNotes([]); }} disabled={!annotated}>Clear marks</button>
            </div>
            <button className="primary" onClick={send} disabled={!annotated || busy}>{busy ? 'Refining…' : rounds ? 'Refine again' : 'Send marks to model'}</button>
            {error && <p className="error">{error}</p>}
            <h4>Versions <span className="muted">(r7)</span></h4>
            <div className="versions">
              {el.versions.map((v, i) => (
                <button key={i} className={`thumb ${i === el.current ? 'active' : ''}`} onClick={() => onPickVersion(i)} title={`version ${i + 1}`} disabled={busy}>
                  <img src={v.startsWith('data:') ? v : svgToDataUrl(v)} alt={`version ${i + 1}`} />
                  <span>v{i + 1}</span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
