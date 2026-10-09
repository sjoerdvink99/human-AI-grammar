// Canvas view — process 6: P6.2 [human modify] infographic_1 → infographic_2 (reposition, edit text and styling,
// add annotations), then P6.3 [tool_3 translate] → svg_file_1 (export).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Store } from '../App.tsx';
import { CHART_TYPES, FONTS, type CanvasElement, type ChartType, type Infographic } from '../../shared/types.ts';
import { elementSvg, exportSvg, textNeededHeight } from '../tools/render.ts';
import { composeInfographic, newId } from '../tools/compose.ts';
import { ensureFonts } from '../tools/text.ts';

type Drag =
  | { mode: 'move'; id: string; sx: number; sy: number; orig: CanvasElement }
  | { mode: 'resize'; id: string; sx: number; sy: number; orig: CanvasElement }
  | { mode: 'end'; id: string; which: 1 | 2; sx: number; sy: number; orig: CanvasElement };

const isTextual = (e: CanvasElement) => e.type === 'text' || e.type === 'annotation';

export function CanvasView({ store }: { store: Store }) {
  const { project: p, update } = store;
  const info = p.infographic;
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.8);
  const [past, setPast] = useState<Infographic[]>([]);
  const [future, setFuture] = useState<Infographic[]>([]);
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [, setFontsTick] = useState(0);
  useEffect(() => {
    const fams = new Set(info?.elements.map((e) => e.fontFamily).filter((f): f is string => !!f));
    ensureFonts([...fams]).then(() => setFontsTick((t) => t + 1));
  }, [info?.elements]);

  const setInfo = useCallback((next: Infographic, record = true) => {
    if (record && p.infographic) {
      setPast((h) => [...h.slice(-49), p.infographic!]);
      setFuture([]);
    }
    update({ infographic: next });
  }, [p.infographic, update]);

  const patchEl = (id: string, patch: Partial<CanvasElement>, record = true) => {
    if (!info) return;
    setInfo(
      {
        ...info,
        elements: info.elements.map((e) => {
          if (e.id !== id) return e;
          const n = { ...e, ...patch };
          if (isTextual(n) && ('text' in patch || 'fontSize' in patch || 'w' in patch || 'fontFamily' in patch)) {
            n.h = Math.max(n.h, Math.ceil(textNeededHeight(n, undefined, n.type === 'annotation' ? 10 : 0)));
          }
          return n;
        }),
      },
      record,
    );
  };

  const undo = () => {
    if (!past.length || !info) return;
    setFuture((f) => [info, ...f]);
    update({ infographic: past[past.length - 1] });
    setPast((h) => h.slice(0, -1));
  };
  const redo = () => {
    if (!future.length || !info) return;
    setPast((h) => [...h, info]);
    update({ infographic: future[0] });
    setFuture((f) => f.slice(1));
  };

  const toSvg = (ev: { clientX: number; clientY: number }) => {
    const pt = svgRef.current!.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const r = pt.matrixTransform(svgRef.current!.getScreenCTM()!.inverse());
    return { x: r.x, y: r.y };
  };

  const startDrag = (ev: React.PointerEvent, el: CanvasElement, mode: Drag['mode'], which: 1 | 2 = 1) => {
    ev.stopPropagation();
    setSelected(el.id);
    const { x, y } = toSvg(ev);
    drag.current = mode === 'end' ? { mode, id: el.id, which, sx: x, sy: y, orig: el } : { mode, id: el.id, sx: x, sy: y, orig: el };
    if (info) setPast((h) => [...h.slice(-49), info]);
    setFuture([]);
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
  };
  const onMove = (ev: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const { x, y } = toSvg(ev);
    const dx = Math.round(x - d.sx);
    const dy = Math.round(y - d.sy);
    const o = d.orig;
    if (d.mode === 'move')
      patchEl(d.id, { x: o.x + dx, y: o.y + dy, ...(o.type === 'line' ? { x2: (o.x2 ?? o.x) + dx, y2: (o.y2 ?? o.y) + dy } : {}) }, false);
    else if (d.mode === 'resize') {
      const w = Math.max(20, o.w + dx);
      const h = Math.max(12, o.h + dy);
      patchEl(d.id, { w, h }, false);
    } else if (d.which === 1) patchEl(d.id, { x: o.x + dx, y: o.y + dy }, false);
    else patchEl(d.id, { x2: (o.x2 ?? o.x) + dx, y2: (o.y2 ?? o.y) + dy }, false);
  };
  const endDrag = () => {
    drag.current = null;
  };

  const addElement = (kind: 'text' | 'annotation' | 'arrow') => {
    if (!info || !p.style) return;
    const pal = p.style.palette;
    const cx = Math.round(info.width / 2 - 120);
    const cy = 120;
    const el: CanvasElement =
      kind === 'arrow'
        ? { id: newId('arrow'), type: 'line', x: cx, y: cy, w: 0, h: 0, x2: cx + 160, y2: cy + 60, stroke: pal.accent, strokeWidth: 3, arrow: true }
        : kind === 'annotation'
          ? { id: newId('note'), type: 'annotation', x: cx, y: cy, w: 240, h: 60, text: 'Annotation', fontFamily: p.style.bodyFont, fontSize: 14, fontWeight: 400, fill: pal.text, stroke: pal.accent }
          : { id: newId('text'), type: 'text', x: cx, y: cy, w: 240, h: 24, text: 'New text', fontFamily: p.style.bodyFont, fontSize: 16, fontWeight: 400, fill: pal.text, highlightColor: pal.accent };
    setInfo({ ...info, elements: [...info.elements, el] });
    setSelected(el.id);
    setTimeout(() => textRef.current?.select(), 0);
  };

  const removeSelected = () => {
    if (!info || !selected) return;
    setInfo({ ...info, elements: info.elements.filter((e) => e.id !== selected) });
    setSelected(null);
  };
  const reorder = (toFront: boolean) => {
    if (!info || !selected) return;
    const el = info.elements.find((e) => e.id === selected)!;
    const rest = info.elements.filter((e) => e.id !== selected);
    setInfo({ ...info, elements: toFront ? [...rest, el] : [el, ...rest] });
  };
  const duplicate = () => {
    if (!info || !selected) return;
    const el = info.elements.find((e) => e.id === selected)!;
    const copy = { ...el, id: newId(el.type), x: el.x + 20, y: el.y + 20, ...(el.type === 'line' ? { x2: (el.x2 ?? 0) + 20, y2: (el.y2 ?? 0) + 20 } : {}) };
    setInfo({ ...info, elements: [...info.elements, copy] });
    setSelected(copy.id);
  };

  /** P6.3 [tool_3 translate]: infographic_2 → svg_file_1 */
  const download = () => {
    if (!info) return;
    const svg = exportSvg(info);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'infographic.svg';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const recompose = () => {
    if (!p.layoutBlueprint || !p.style || !confirm('Discard canvas edits and recompose from the selected layout?')) return;
    setInfo(
      composeInfographic({
        blueprint: p.layoutBlueprint,
        title: p.storyGoal || 'Untitled infographic',
        pieces: p.storyPieces,
        units: p.storyUnits,
        highlights: p.highlights,
        charts: p.charts,
        icons: p.icons,
        style: p.style,
      }),
    );
    setSelected(null);
  };

  // keyboard: delete, nudge, undo/redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!selected || !info) return;
      const el = info.elements.find((x) => x.id === selected);
      if (!el) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      }
      const step = e.shiftKey ? 10 : 1;
      const mv: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (mv[e.key]) {
        e.preventDefault();
        const [dx, dy] = mv[e.key];
        patchEl(el.id, { x: el.x + dx, y: el.y + dy, ...(el.type === 'line' ? { x2: (el.x2 ?? 0) + dx, y2: (el.y2 ?? 0) + dy } : {}) });
      }
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!info) return <div className="empty">Select a layout first.</div>;
  const sel = info.elements.find((e) => e.id === selected) ?? null;
  const pal = info.palette;

  return (
    <div className="canvas-view">
      <div className="toolbar">
        <button onClick={() => addElement('text')}>+ Text</button>
        <button onClick={() => addElement('annotation')}>+ Annotation</button>
        <button onClick={() => addElement('arrow')}>+ Arrow</button>
        <span className="sep" />
        <button onClick={undo} disabled={!past.length} title="Undo (⌘Z)">↶ Undo</button>
        <button onClick={redo} disabled={!future.length} title="Redo (⇧⌘Z)">↷ Redo</button>
        <span className="sep" />
        <label className="zoom">
          Zoom
          <input type="range" min={0.3} max={1.5} step={0.05} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
          {Math.round(zoom * 100)}%
        </label>
        <span className="grow" />
        <button className="ghost" onClick={recompose}>Recompose</button>
        <button className="primary" onClick={download}>⬇ Export SVG</button>
      </div>
      <div className="canvas-body">
        <div className="canvas-scroll" onPointerDown={() => setSelected(null)}>
          <svg
            ref={svgRef}
            className="canvas"
            width={info.width * zoom}
            height={info.height * zoom}
            viewBox={`0 0 ${info.width} ${info.height}`}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerLeave={endDrag}
          >
            <rect width={info.width} height={info.height} fill={info.background} onPointerDown={() => setSelected(null)} />
            {info.elements.map((el) => (
              <g key={el.id} className="el">
                <g dangerouslySetInnerHTML={{ __html: elementSvg(el, pal) }} />
                {el.type === 'line' ? (
                  <line x1={el.x} y1={el.y} x2={el.x2} y2={el.y2} stroke="transparent" strokeWidth={14} className="hit" onPointerDown={(e) => startDrag(e, el, 'move')} />
                ) : (
                  <rect
                    x={el.x}
                    y={el.y}
                    width={el.w}
                    height={el.h}
                    fill="transparent"
                    className="hit"
                    onPointerDown={(e) => startDrag(e, el, 'move')}
                    onDoubleClick={() => setTimeout(() => textRef.current?.focus(), 0)}
                  />
                )}
              </g>
            ))}
            {sel &&
              (sel.type === 'line' ? (
                <>
                  <circle cx={sel.x} cy={sel.y} r={6} className="handle" onPointerDown={(e) => startDrag(e, sel, 'end', 1)} />
                  <circle cx={sel.x2} cy={sel.y2} r={6} className="handle" onPointerDown={(e) => startDrag(e, sel, 'end', 2)} />
                </>
              ) : (
                <>
                  <rect x={sel.x - 2} y={sel.y - 2} width={sel.w + 4} height={sel.h + 4} className="sel-outline" />
                  <rect x={sel.x + sel.w - 5} y={sel.y + sel.h - 5} width={10} height={10} className="handle" onPointerDown={(e) => startDrag(e, sel, 'resize')} />
                </>
              ))}
          </svg>
        </div>
        <aside className="panel props">
          {!sel && (
            <>
              <h3>Canvas</h3>
              <label>
                Background <input type="color" value={info.background} onChange={(e) => setInfo({ ...info, background: e.target.value })} />
              </label>
              <label>
                Height <input type="number" value={info.height} onChange={(e) => setInfo({ ...info, height: Math.max(200, +e.target.value) })} />
              </label>
              <p className="muted small">
                Click an element to edit it. Drag to move it, and drag the corner handle to resize it. Arrow keys nudge the selection, Delete removes it, and ⌘Z undoes.
              </p>
            </>
          )}
          {sel && (
            <>
              <h3>{sel.type === 'line' ? 'Line / arrow' : sel.type[0].toUpperCase() + sel.type.slice(1)}</h3>
              {isTextual(sel) && (
                <>
                  <textarea ref={textRef} rows={4} value={sel.text ?? ''} onChange={(e) => patchEl(sel.id, { text: e.target.value })} />
                  <label>
                    Font
                    <select value={sel.fontFamily} onChange={(e) => patchEl(sel.id, { fontFamily: e.target.value })}>
                      {FONTS.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Size <input type="number" min={8} max={96} value={sel.fontSize ?? 14} onChange={(e) => patchEl(sel.id, { fontSize: +e.target.value })} />
                  </label>
                  <label>
                    Weight
                    <select value={sel.fontWeight ?? 400} onChange={(e) => patchEl(sel.id, { fontWeight: +e.target.value })}>
                      {[400, 600, 700, 800].map((w) => (
                        <option key={w} value={w}>{w}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Color <input type="color" value={sel.fill ?? '#000000'} onChange={(e) => patchEl(sel.id, { fill: e.target.value })} />
                  </label>
                  {sel.highlights && sel.highlights.length > 0 && (
                    <label>
                      Highlight color <input type="color" value={sel.highlightColor ?? pal.accent} onChange={(e) => patchEl(sel.id, { highlightColor: e.target.value })} />
                    </label>
                  )}
                  {sel.type === 'annotation' && (
                    <label>
                      Note color <input type="color" value={sel.stroke ?? pal.accent} onChange={(e) => patchEl(sel.id, { stroke: e.target.value })} />
                    </label>
                  )}
                </>
              )}
              {sel.type === 'rect' && (
                <>
                  <label>
                    Fill <input type="color" value={sel.fill ?? '#ffffff'} onChange={(e) => patchEl(sel.id, { fill: e.target.value })} />
                  </label>
                  <label>
                    Border <input type="color" value={sel.stroke ?? '#000000'} onChange={(e) => patchEl(sel.id, { stroke: e.target.value })} />
                  </label>
                  <label>
                    Corner radius <input type="number" min={0} max={80} value={sel.radius ?? 0} onChange={(e) => patchEl(sel.id, { radius: +e.target.value })} />
                  </label>
                </>
              )}
              {sel.type === 'chart' && sel.chart && (
                <label>
                  Chart type
                  <select value={sel.chart.type} onChange={(e) => patchEl(sel.id, { chart: { ...sel.chart!, type: e.target.value as ChartType } })}>
                    {CHART_TYPES.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
              )}
              {sel.type === 'line' && (
                <>
                  <label>
                    Color <input type="color" value={sel.stroke ?? '#000000'} onChange={(e) => patchEl(sel.id, { stroke: e.target.value })} />
                  </label>
                  <label>
                    Width <input type="number" min={1} max={12} value={sel.strokeWidth ?? 2} onChange={(e) => patchEl(sel.id, { strokeWidth: +e.target.value })} />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={!!sel.arrow} onChange={(e) => patchEl(sel.id, { arrow: e.target.checked })} /> Arrowhead
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={!!sel.dashed} onChange={(e) => patchEl(sel.id, { dashed: e.target.checked })} /> Dashed
                  </label>
                </>
              )}
              {sel.type !== 'line' && (
                <div className="xywh">
                  {(['x', 'y', 'w', 'h'] as const).map((k) => (
                    <label key={k}>
                      {k}
                      <input type="number" value={Math.round(sel[k])} onChange={(e) => patchEl(sel.id, { [k]: +e.target.value })} />
                    </label>
                  ))}
                </div>
              )}
              <div className="row wrap">
                <button className="small" onClick={() => reorder(true)}>To front</button>
                <button className="small" onClick={() => reorder(false)}>To back</button>
                <button className="small" onClick={duplicate}>Duplicate</button>
                <button className="small danger" onClick={removeSelected}>Delete</button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
