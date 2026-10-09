import { useRef, useState } from 'react';
import type { Action, AppState } from '../state';
import type { Infographic, InfographicElement } from '../../../shared/types';
import { elementSvg, textHeight } from '../../../shared/svg';
import { composeInfographic, exportSvg } from '../../../shared/compose';
import { layoutContent } from './LayoutStep';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

/** Process 6: [tool_3 compose] -> infographic -> [human modify] -> [tool_3 translate] -> svg_file */
export function InfographicStep({ state, dispatch }: Props) {
  const info = state.infographic;
  const [selected, setSelected] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; orig: InfographicElement } | null>(null);
  const undo = useRef<Infographic[]>([]);

  if (!info || !state.layout_blueprint) return <section className="panel">Select a layout blueprint first (step 4).</section>;

  const setInfo = (next: Infographic, record = true) => {
    if (record) undo.current.push(info);
    dispatch({ type: 'set', patch: { infographic: next } });
  };
  const updateEl = (id: string, patch: Partial<InfographicElement>, record = true) =>
    setInfo({ ...info, elements: info.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as InfographicElement) : e)) }, record);

  const toSvgPoint = (ev: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * info.width, y: ((ev.clientY - r.top) / r.height) * info.height };
  };

  const onDown = (ev: React.PointerEvent, el: InfographicElement) => {
    ev.stopPropagation();
    setSelected(el.id);
    const p = toSvgPoint(ev);
    undo.current.push(info);
    drag.current = { id: el.id, sx: p.x, sy: p.y, orig: el };
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
  };
  const onMove = (ev: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toSvgPoint(ev);
    const dx = Math.round(p.x - d.sx);
    const dy = Math.round(p.y - d.sy);
    const patch: Record<string, number> = { x: d.orig.x + dx, y: d.orig.y + dy };
    if (d.orig.type === 'line') Object.assign(patch, { x2: d.orig.x2 + dx, y2: d.orig.y2 + dy });
    updateEl(d.id, patch as Partial<InfographicElement>, false);
  };
  const onUp = () => (drag.current = null);

  const sel = info.elements.find((e) => e.id === selected);

  const download = () => {
    const svg_file = exportSvg(info); // tool_3 translate
    const blob = new Blob([svg_file], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(state.style?.title ?? 'infographic').replace(/[^\w]+/g, '-').toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const recompose = () => {
    const c = layoutContent(state);
    if (c && confirm('Recompose from the blueprint? Your manual edits will be replaced (Undo is available).')) {
      setInfo(composeInfographic(state.layout_blueprint!, c));
      setSelected(null);
    }
  };

  return (
    <div className="step infographic-step">
      <section className="panel canvas-panel">
        <div className="row spread">
          <h2>5 · Infographic</h2>
          <div className="row">
            <button disabled={undo.current.length === 0} onClick={() => dispatch({ type: 'set', patch: { infographic: undo.current.pop()! } })}>
              Undo
            </button>
            <button onClick={recompose}>Recompose</button>
            <button className="primary" onClick={download}>
              Export SVG
            </button>
          </div>
        </div>
        <p className="muted">Click an element to select it, drag to move it, edit it in the inspector.</p>
        <div className="canvas-wrap">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${info.width} ${info.height}`}
            width={info.width}
            style={{ maxWidth: '100%', height: 'auto', background: info.background }}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerDown={() => setSelected(null)}
          >
            {info.elements.map((el) => (
              <g
                key={el.id}
                className={`el ${selected === el.id ? 'sel' : ''}`}
                onPointerDown={(ev) => onDown(ev, el)}
                dangerouslySetInnerHTML={{ __html: elementSvg(el) }}
              />
            ))}
            {sel && <SelectionBox el={sel} />}
          </svg>
        </div>
      </section>
      <aside className="panel inspector">
        <h3>Inspector</h3>
        {!sel && <p className="muted">Nothing selected.</p>}
        {sel && (
          <div className="form">
            <div className="muted">
              {sel.type} · {sel.id}
            </div>
            {sel.type === 'text' && (
              <>
                <label>
                  Text
                  <textarea rows={4} value={sel.text} onChange={(e) => updateEl(sel.id, { text: e.target.value })} />
                </label>
                <label>
                  Font size
                  <input type="number" min={8} max={72} value={sel.fontSize} onChange={(e) => updateEl(sel.id, { fontSize: Number(e.target.value) })} />
                </label>
                <label>
                  Width
                  <input type="number" min={40} max={info.width} value={Math.round(sel.w)} onChange={(e) => updateEl(sel.id, { w: Number(e.target.value) })} />
                </label>
                <label>
                  Colour <input type="color" value={sel.fill} onChange={(e) => updateEl(sel.id, { fill: e.target.value })} />
                </label>
              </>
            )}
            {sel.type === 'rect' && (
              <>
                <label>
                  Fill <input type="color" value={sel.fill} onChange={(e) => updateEl(sel.id, { fill: e.target.value })} />
                </label>
                <label>
                  Width
                  <input type="number" value={Math.round(sel.w)} onChange={(e) => updateEl(sel.id, { w: Number(e.target.value) })} />
                </label>
                <label>
                  Height
                  <input type="number" value={Math.round(sel.h)} onChange={(e) => updateEl(sel.id, { h: Number(e.target.value) })} />
                </label>
              </>
            )}
            {sel.type === 'icon' && (
              <>
                <label>
                  Colour <input type="color" value={sel.color} onChange={(e) => updateEl(sel.id, { color: e.target.value })} />
                </label>
                <label>
                  Size
                  <input type="number" min={16} max={200} value={sel.size} onChange={(e) => updateEl(sel.id, { size: Number(e.target.value) })} />
                </label>
              </>
            )}
            {sel.type === 'chart' && (
              <>
                <label>
                  Chart title
                  <input value={sel.spec.title} onChange={(e) => updateEl(sel.id, { spec: { ...sel.spec, title: e.target.value } })} />
                </label>
                <label>
                  Width
                  <input type="number" value={Math.round(sel.w)} onChange={(e) => updateEl(sel.id, { w: Number(e.target.value) })} />
                </label>
                <label>
                  Height
                  <input type="number" value={Math.round(sel.h)} onChange={(e) => updateEl(sel.id, { h: Number(e.target.value) })} />
                </label>
              </>
            )}
            {sel.type === 'line' && (
              <label>
                Colour <input type="color" value={sel.stroke} onChange={(e) => updateEl(sel.id, { stroke: e.target.value })} />
              </label>
            )}
            <div className="row">
              <button
                onClick={() => {
                  const i = info.elements.findIndex((e) => e.id === sel.id);
                  const els = [...info.elements];
                  els.push(els.splice(i, 1)[0]);
                  setInfo({ ...info, elements: els });
                }}
              >
                Bring to front
              </button>
              <button
                className="danger"
                onClick={() => {
                  setInfo({ ...info, elements: info.elements.filter((e) => e.id !== sel.id) });
                  setSelected(null);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        )}
        <h3>Canvas</h3>
        <label>
          Background <input type="color" value={info.background} onChange={(e) => setInfo({ ...info, background: e.target.value })} />
        </label>
        <label>
          Height
          <input type="number" min={200} value={info.height} onChange={(e) => setInfo({ ...info, height: Number(e.target.value) })} />
        </label>
      </aside>
    </div>
  );
}

function SelectionBox({ el }: { el: InfographicElement }) {
  let box: { x: number; y: number; w: number; h: number };
  if (el.type === 'line') box = { x: Math.min(el.x, el.x2), y: Math.min(el.y, el.y2), w: Math.abs(el.x2 - el.x), h: Math.abs(el.y2 - el.y) };
  else if (el.type === 'icon') box = { x: el.x, y: el.y, w: el.size, h: el.size };
  else if (el.type === 'text') box = { x: el.x, y: el.y, w: el.w, h: textHeight(el.text, el.w, el.fontSize) + el.fontSize * 0.3 };
  else box = { x: el.x, y: el.y, w: el.w, h: el.h };
  return <rect x={box.x - 3} y={box.y - 3} width={box.w + 6} height={box.h + 6} fill="none" stroke="#2563eb" strokeDasharray="4 3" pointerEvents="none" />;
}
