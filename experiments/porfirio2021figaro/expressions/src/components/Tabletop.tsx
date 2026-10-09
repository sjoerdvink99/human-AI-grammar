import { useRef, type ReactNode, type RefObject } from 'react';
import type { Figurine, Layout, Point } from '../types';

export interface FigurineView {
  p: Point;
  badge?: string;
  bubble?: string;
  dim?: boolean;
}

export function svgPoint(svg: SVGSVGElement | null, e: { clientX: number; clientY: number }): Point {
  if (!svg) return { x: 0, y: 0 };
  const m = svg.getScreenCTM();
  if (!m) return { x: 0, y: 0 };
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return { x: Math.round(pt.x), y: Math.round(pt.y) };
}

/**
 * The simulated table surface: shows projected_layout as the projector's image
 * and the two figurines on top of it.
 */
export function Tabletop(props: {
  layout: Layout;
  projected: string;
  figurines?: Partial<Record<Figurine, FigurineView>>;
  draggable?: boolean;
  onFigurineMove?: (fig: Figurine, p: Point, down: boolean) => void;
  svgRef?: RefObject<SVGSVGElement | null>;
  children?: ReactNode;
  under?: ReactNode;
  className?: string;
}) {
  const own = useRef<SVGSVGElement>(null);
  const ref = props.svgRef ?? own;
  const dragging = useRef<Figurine | null>(null);
  const { layout } = props;
  const clamp = (p: Point): Point => ({
    x: Math.max(14, Math.min(layout.width - 14, p.x)),
    y: Math.max(14, Math.min(layout.height - 14, p.y)),
  });

  return (
    <svg
      ref={ref}
      className={`tabletop ${props.className ?? ''}`}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      onPointerMove={(e) => {
        if (dragging.current) props.onFigurineMove?.(dragging.current, clamp(svgPoint(ref.current, e)), true);
      }}
      onPointerUp={(e) => {
        if (dragging.current) {
          props.onFigurineMove?.(dragging.current, clamp(svgPoint(ref.current, e)), false);
          dragging.current = null;
        }
      }}
    >
      {props.projected && <image href={props.projected} x={0} y={0} width={layout.width} height={layout.height} />}
      {props.under}
      {props.figurines &&
        (Object.entries(props.figurines) as [Figurine, FigurineView][]).map(([fig, v]) => (
          <g
            key={fig}
            className={`figurine figurine-${fig} ${props.draggable ? 'draggable' : ''} ${v.dim ? 'dim' : ''}`}
            transform={`translate(${v.p.x} ${v.p.y})`}
            onPointerDown={(e) => {
              if (!props.draggable) return;
              e.stopPropagation();
              (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
              dragging.current = fig;
              props.onFigurineMove?.(fig, clamp(svgPoint(ref.current, e)), true);
            }}
          >
            <circle r={18} />
            <text textAnchor="middle" dy="0.35em">
              {fig === 'human' ? 'H' : 'R'}
            </text>
            {v.badge && (
              <g className="badge" transform="translate(0 -32)">
                <rect x={-44} y={-11} width={88} height={20} rx={10} />
                <text textAnchor="middle" dy="0.3em">
                  {v.badge}
                </text>
              </g>
            )}
            {v.bubble && (
              <foreignObject x={22} y={-60} width={220} height={60} className="bubble-fo">
                <div className="bubble">{v.bubble}</div>
              </foreignObject>
            )}
          </g>
        ))}
      {props.children}
    </svg>
  );
}

export function PathLine({ points, cls }: { points: Point[]; cls: string }) {
  if (points.length < 2) return null;
  return <polyline className={cls} points={points.map((p) => `${p.x},${p.y}`).join(' ')} />;
}
