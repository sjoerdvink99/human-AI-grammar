// [human specify] (spatial part): sketch corrections directly on the selected chart -> annotation (instruction spatial).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Result } from 'vega-embed';
import type { Annotation, Shape, ShapeKind } from '../../../shared/types.ts';
import { ChartView } from './ChartView.tsx';

const COLORS = ['#e4572e', '#2e86ab', '#29a329', '#111111'];

type ScaleLike = ((v: unknown) => number) & { invert?: (px: number) => unknown; bandwidth?: () => number; domain: () => unknown[]; type?: string };

function scaleInfo(view: Result['view'] | undefined, name: 'x' | 'y') {
  try { return view?.scale(name) as unknown as ScaleLike | undefined; } catch { return undefined; }
}

function invert(scale: ScaleLike | undefined, px: number): unknown {
  if (!scale) return undefined;
  if (typeof scale.invert === 'function') {
    const v = scale.invert(px);
    return v instanceof Date ? v.toISOString().slice(0, 10) : v;
  }
  if (typeof scale.bandwidth === 'function') {
    const bw = scale.bandwidth();
    const hit = scale.domain().find((d) => { const s = scale(d); return px >= s - 1 && px <= s + Math.max(bw, 2) + 1; });
    if (hit !== undefined) return hit;
    // nearest band
    let best: unknown, dist = Infinity;
    for (const d of scale.domain()) { const c = scale(d) + bw / 2; if (Math.abs(c - px) < dist) { dist = Math.abs(c - px); best = d; } }
    return best;
  }
  return undefined;
}

export function AnnotationCanvas({ spec, value, onChange }: {
  spec: string; value: Annotation | null; onChange: (a: Annotation) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<Result['view'] | undefined>(undefined);
  const [size, setSize] = useState({ w: 400, h: 300 });
  const [tool, setTool] = useState<ShapeKind>('pen');
  const [color, setColor] = useState(COLORS[0]);
  const drawing = useRef<Shape | null>(null);
  const shapes = value?.shapes ?? [];

  const onRendered = useCallback((result: Result | undefined) => {
    viewRef.current = result?.view;
    const el = wrapRef.current?.querySelector('.chart-view > div') as HTMLElement | null;
    if (el) setSize({ w: Math.max(el.scrollWidth, 50), h: Math.max(el.scrollHeight, 50) });
  }, []);

  const toAnnotation = useCallback((list: Shape[]): Annotation => {
    const view = viewRef.current;
    const [ox, oy] = view ? view.origin() : [0, 0];
    const sx = scaleInfo(view, 'x'), sy = scaleInfo(view, 'y');
    const enriched = list.map((s) => {
      const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y);
      const key = s.kind === 'pen'
        ? [s.points[0], { x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, s.points[s.points.length - 1]]
        : s.points;
      return { ...s, dataPoints: key.map((p) => ({ x: invert(sx, p.x - ox), y: invert(sy, p.y - oy) })) };
    });
    return {
      width: size.w, height: size.h, shapes: enriched,
      scales: { x: sx ? `${sx.type ?? 'scale'} domain ${JSON.stringify(sx.domain()).slice(0, 200)}` : undefined, y: sy ? `${sy.type ?? 'scale'} domain ${JSON.stringify(sy.domain()).slice(0, 200)}` : undefined },
    };
  }, [size]);

  // draw
  useEffect(() => {
    const c = canvasRef.current; if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const all = drawing.current ? [...shapes, drawing.current] : shapes;
    for (const s of all) drawShape(ctx, s);
  });

  const pos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const [, force] = useState(0);
  const down = (e: React.PointerEvent) => {
    const p = pos(e);
    if (tool === 'note') {
      const text = window.prompt('Note text');
      if (text) onChange(toAnnotation([...shapes, { kind: 'note', color, points: [p], text }]));
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = { kind: tool, color, points: [p, p] };
    force((n) => n + 1);
  };
  const move = (e: React.PointerEvent) => {
    const d = drawing.current; if (!d) return;
    const p = pos(e);
    if (d.kind === 'pen') d.points.push(p); else d.points[1] = p;
    force((n) => n + 1);
  };
  const up = () => {
    const d = drawing.current; drawing.current = null;
    if (d && (d.points.length > 2 || Math.hypot(d.points[1].x - d.points[0].x, d.points[1].y - d.points[0].y) > 4)) {
      onChange(toAnnotation([...shapes, d]));
    } else force((n) => n + 1);
  };

  return (
    <div className="annotator">
      <div className="toolbar">
        {(['pen', 'rect', 'arrow', 'note'] as ShapeKind[]).map((t) => (
          <button key={t} className={tool === t ? 'on' : ''} onClick={() => setTool(t)}>{{ pen: '✎ Pen', rect: '▭ Box', arrow: '➚ Arrow', note: 'T Note' }[t]}</button>
        ))}
        <span className="sep" />
        {COLORS.map((c) => <button key={c} className={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}
        <span className="sep" />
        <button disabled={!shapes.length} onClick={() => onChange(toAnnotation(shapes.slice(0, -1)))}>Undo</button>
        <button disabled={!shapes.length} onClick={() => onChange(toAnnotation([]))}>Clear</button>
      </div>
      <div className="annot-wrap" ref={wrapRef}>
        <ChartView spec={spec} onRendered={onRendered} />
        <canvas ref={canvasRef} width={size.w} height={size.h} style={{ width: size.w, height: size.h }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} />
      </div>
    </div>
  );
}

function drawShape(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const [a, b] = s.points;
  if (s.kind === 'pen') {
    ctx.beginPath(); s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
  } else if (s.kind === 'rect') {
    ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  } else if (s.kind === 'arrow') {
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - 12 * Math.cos(ang - 0.4), b.y - 12 * Math.sin(ang - 0.4));
    ctx.lineTo(b.x - 12 * Math.cos(ang + 0.4), b.y - 12 * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill();
  } else if (s.kind === 'note') {
    ctx.font = 'bold 13px system-ui'; ctx.fillText(s.text ?? '', a.x, a.y);
  }
}
