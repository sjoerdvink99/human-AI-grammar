// A 512×512 working surface: found object + layout boxes (movable/resizable) + freehand strokes.
// Used for [human modify] layout, [human generate] sketch, and [human generate] drawing.
import { useRef, useState } from 'react';
import type { Box, FoundObject, Layout, Point, Stroke } from '../types';
import { CANVAS } from '../types';

export type SurfaceMode = 'layout' | 'sketch' | 'view';

interface Props {
  mode: SurfaceMode;
  foundObject?: FoundObject;
  layout?: Layout;
  onLayout?: (l: Layout) => void;
  strokes: Stroke[];
  onStrokes?: (s: Stroke[]) => void;
  underlay?: string;
  underlayOpacity?: number;
  showBoxes?: boolean;
  pen?: { width: number; color: string };
  size?: number;
}

type Drag = { id: string; kind: 'move' | 'resize'; start: Point; orig: Box } | null;

export function Surface({ mode, foundObject, layout, onLayout, strokes, onStrokes, underlay, underlayOpacity = 1, showBoxes = true, pen = { width: 3, color: '#222' }, size = CANVAS }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [current, setCurrent] = useState<Point[] | null>(null);

  const toLocal = (e: React.PointerEvent): Point => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.max(0, Math.min(CANVAS, p.x)), y: Math.max(0, Math.min(CANVAS, p.y)) };
  };

  const onDown = (e: React.PointerEvent) => {
    if (mode !== 'sketch' || !onStrokes) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setCurrent([toLocal(e)]);
  };
  const onMove = (e: React.PointerEvent) => {
    if (current) setCurrent([...current, toLocal(e)]);
    else if (drag && layout && onLayout) {
      const p = toLocal(e);
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      onLayout(layout.map((b) => {
        if (b.id !== drag.id) return b;
        if (drag.kind === 'move') return { ...b, x: Math.max(0, Math.min(CANVAS - b.w, drag.orig.x + dx)), y: Math.max(0, Math.min(CANVAS - b.h, drag.orig.y + dy)) };
        if (b.isObject) { // keep the photo's aspect ratio
          const s = Math.max(0.1, (drag.orig.w + dx) / drag.orig.w);
          return { ...b, w: Math.min(CANVAS - b.x, drag.orig.w * s), h: Math.min(CANVAS - b.y, drag.orig.h * s) };
        }
        return { ...b, w: Math.max(16, Math.min(CANVAS - b.x, drag.orig.w + dx)), h: Math.max(16, Math.min(CANVAS - b.y, drag.orig.h + dy)) };
      }));
    }
  };
  const onUp = () => {
    if (current && onStrokes) onStrokes([...strokes, { points: current, width: pen.width, color: pen.color }]);
    setCurrent(null);
    setDrag(null);
  };

  const startDrag = (e: React.PointerEvent, b: Box, kind: 'move' | 'resize') => {
    if (mode !== 'layout') return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ id: b.id, kind, start: toLocal(e), orig: b });
  };

  const obj = layout?.find((b) => b.isObject);
  const path = (pts: Point[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg
      ref={svgRef}
      className={`surface mode-${mode}`}
      viewBox={`0 0 ${CANVAS} ${CANVAS}`}
      width={size}
      height={size}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
    >
      <rect width={CANVAS} height={CANVAS} fill="#fff" />
      {underlay && <image href={underlay} width={CANVAS} height={CANVAS} opacity={underlayOpacity} />}
      {!underlay && foundObject && obj && <image href={foundObject.dataUrl} x={obj.x} y={obj.y} width={obj.w} height={obj.h} preserveAspectRatio="none" />}
      {showBoxes && layout?.map((b) => (
        <g key={b.id} className={`box ${b.isObject ? 'box-object' : ''}`}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} onPointerDown={(e) => startDrag(e, b, 'move')} />
          <text x={b.x + 4} y={b.y + 14}>{b.isObject ? `★ ${b.label}` : b.label}</text>
          {mode === 'layout' && <rect className="handle" x={b.x + b.w - 7} y={b.y + b.h - 7} width={12} height={12} onPointerDown={(e) => startDrag(e, b, 'resize')} />}
        </g>
      ))}
      <g className="strokes" pointerEvents="none">
        {strokes.map((s, i) => <path key={i} d={path(s.points)} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
        {current && <path d={path(current)} stroke={pen.color} strokeWidth={pen.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      </g>
    </svg>
  );
}
