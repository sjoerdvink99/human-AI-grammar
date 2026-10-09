// Tool translate: validated shape records -> visual (SVG). Rendered via React elements, never raw HTML.
import type { Shape } from '../../shared/types.ts';

export function ShapeEl({ s }: { s: Shape }) {
  const p = { fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth, opacity: s.opacity };
  switch (s.type) {
    case 'rect': return <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} {...p} />;
    case 'circle': return <circle cx={s.cx} cy={s.cy} r={s.r} {...p} />;
    case 'ellipse': return <ellipse cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} {...p} />;
    case 'polygon': return <polygon points={s.points.join(' ')} {...p} />;
    case 'path': return <path d={s.d} {...p} />;
    case 'line': return <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} {...p} />;
  }
}

export function ShapeSvg({ shapes, x, y, width, height, preserve = 'none' }: { shapes: Shape[]; x?: number; y?: number; width?: number | string; height?: number | string; preserve?: string }) {
  return (
    <svg x={x} y={y} width={width} height={height} viewBox="0 0 100 100" preserveAspectRatio={preserve} overflow="visible" style={{ pointerEvents: 'none' }}>
      {shapes.map((s, i) => <ShapeEl key={i} s={s} />)}
    </svg>
  );
}
