// Process 3: [human select] places anchors, [human specify] drags each anchor to set its displacement arrow.
import { useRef } from 'react';

export interface Anchor { x: number; y: number }
export interface Displacement { dx: number; dy: number }

interface Props {
  src: string;
  width: number;
  height: number;
  anchors: Anchor[];
  displacements: Displacement[];
  onChange: (anchors: Anchor[], displacements: Displacement[]) => void;
}

export function DragCanvas({ src, width, height, anchors, displacements, onChange }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);
  const r = Math.max(5, Math.max(width, height) / 80);

  const toImage = (e: React.PointerEvent) => {
    const b = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * width, y: ((e.clientY - b.top) / b.height) * height };
  };

  return (
    <div className="stage">
      <img src={src} width={width} height={height} alt="scheme" draggable={false} />
      <svg
        ref={svg}
        className="overlay drag"
        viewBox={`0 0 ${width} ${height}`}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          const p = toImage(e);
          // Grab an existing arrow head or anchor, else place a new anchor.
          const hit = anchors.findIndex((a, i) => {
            const t = { x: a.x + displacements[i].dx, y: a.y + displacements[i].dy };
            return Math.hypot(t.x - p.x, t.y - p.y) < r * 1.6 || Math.hypot(a.x - p.x, a.y - p.y) < r * 1.6;
          });
          if (hit >= 0) dragging.current = hit;
          else {
            dragging.current = anchors.length;
            onChange([...anchors, p], [...displacements, { dx: 0, dy: 0 }]);
          }
        }}
        onPointerMove={(e) => {
          const i = dragging.current;
          if (i === null || !anchors[i]) return;
          const p = toImage(e);
          const next = displacements.slice();
          next[i] = { dx: p.x - anchors[i].x, dy: p.y - anchors[i].y };
          onChange(anchors, next);
        }}
        onPointerUp={() => (dragging.current = null)}
      >
        <defs>
          <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 z" fill="#ff00aa" />
          </marker>
        </defs>
        {anchors.map((a, i) => {
          const d = displacements[i];
          return (
            <g key={i}>
              <line x1={a.x} y1={a.y} x2={a.x + d.dx} y2={a.y + d.dy} stroke="#ff00aa" strokeWidth={r / 2} markerEnd="url(#arrowhead)" />
              <circle cx={a.x} cy={a.y} r={r} fill="#ff00aa" stroke="white" strokeWidth={2} />
              <text x={a.x + r * 1.4} y={a.y - r * 1.4} fontSize={r * 2.6} fill="#ff00aa" stroke="white" strokeWidth={0.8}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
