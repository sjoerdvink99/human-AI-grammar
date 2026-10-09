// A drawing surface in logical image coordinates. Used for sketch (human generate),
// painted regions and asset borders (human select), and as the composite canvas (human compose).
import { useRef, useState, type ReactNode } from 'react';
import type { Point, Stroke } from '../types';
import { strokePath } from '../tools';

export interface PaintTool { color: string; width: number; onStroke(s: Stroke): void }

export function toLocal(svg: SVGSVGElement, e: { clientX: number; clientY: number }): Point {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const m = svg.getScreenCTM();
  const p = m ? pt.matrixTransform(m.inverse()) : pt;
  return { x: p.x, y: p.y };
}

export function StrokeLayer({ strokes, opacity = 1 }: { strokes: Stroke[]; opacity?: number }) {
  return (
    <g opacity={opacity} pointerEvents="none">
      {strokes.map((s, i) => (
        <path key={i} d={strokePath(s)} fill="none" stroke={s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </g>
  );
}

export function Stage({ w, h, display, paint, children, svgRef, onDrop }: {
  w: number; h: number; display: number;
  paint?: PaintTool;
  children?: ReactNode;
  svgRef?: React.MutableRefObject<SVGSVGElement | null>;
  onDrop?(p: Point, e: React.DragEvent): void;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [live, setLive] = useState<Point[] | null>(null);
  const setRef = (el: SVGSVGElement | null) => { ref.current = el; if (svgRef) svgRef.current = el; };

  return (
    <svg
      ref={setRef}
      className={'stage' + (paint ? ' painting' : '')}
      viewBox={`0 0 ${w} ${h}`}
      width={display}
      height={(display * h) / w}
      onPointerDown={(e) => {
        if (!paint || !ref.current) return;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setLive([toLocal(ref.current, e)]);
      }}
      onPointerMove={(e) => {
        if (!live || !ref.current) return;
        const p = toLocal(ref.current, e);
        setLive((l) => (l ? [...l, p] : l));
      }}
      onPointerUp={() => {
        if (live && paint) paint.onStroke({ points: live, color: paint.color, width: paint.width });
        setLive(null);
      }}
      onDragOver={(e) => onDrop && e.preventDefault()}
      onDrop={(e) => {
        if (!onDrop || !ref.current) return;
        e.preventDefault();
        onDrop(toLocal(ref.current, e), e);
      }}
    >
      <rect width={w} height={h} fill="url(#checker)" />
      <defs>
        <pattern id="checker" width="32" height="32" patternUnits="userSpaceOnUse">
          <rect width="32" height="32" fill="#f3f3f3" />
          <rect width="16" height="16" fill="#e4e4e4" />
          <rect x="16" y="16" width="16" height="16" fill="#e4e4e4" />
        </pattern>
      </defs>
      {children}
      {live && paint && (
        <path d={strokePath({ points: live, color: paint.color, width: paint.width })} fill="none" stroke={paint.color}
          strokeWidth={paint.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.6} pointerEvents="none" />
      )}
    </svg>
  );
}
