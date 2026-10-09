// r5 node-link view with a rectangular brush. Dragging = P2 [human select] → r6 (selection spatial).
import { useRef, useState } from 'react';
import type { Graph, Rect } from '../../../shared/types.ts';
import { GraphDraw, layout } from './GraphDraw.tsx';

export function GraphBrush({
  r5,
  r6,
  onBrush,
  size = 340,
}: {
  r5: Graph;
  r6: Rect | null;
  onBrush: (rect: Rect) => void;
  size?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Rect | null>(null);
  const toUnit = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / size, y: (e.clientY - b.top) / size };
  };
  const shown = drag ?? r6;
  const pos = layout(r5);
  const inside = new Map<string, string>();
  if (shown) {
    const [xa, xb] = [Math.min(shown.x0, shown.x1), Math.max(shown.x0, shown.x1)];
    const [ya, yb] = [Math.min(shown.y0, shown.y1), Math.max(shown.y0, shown.y1)];
    for (const n of r5.nodes) {
      const p = pos[n.id];
      if (p.x >= xa && p.x <= xb && p.y >= ya && p.y <= yb) inside.set(n.id, '#111');
    }
  }
  return (
    <div
      ref={ref}
      className="brush-area"
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        const p = toUnit(e);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const p = toUnit(e);
        setDrag({ ...drag, x1: p.x, y1: p.y });
      }}
      onPointerUp={() => {
        if (drag && Math.abs(drag.x1 - drag.x0) > 0.01 && Math.abs(drag.y1 - drag.y0) > 0.01) onBrush(drag);
        setDrag(null);
      }}
    >
      <GraphDraw graph={r5} width={size} height={size} highlight={inside} showIds>
        {shown && (
          <rect
            x={Math.min(shown.x0, shown.x1) * size}
            y={Math.min(shown.y0, shown.y1) * size}
            width={Math.abs(shown.x1 - shown.x0) * size}
            height={Math.abs(shown.y1 - shown.y0) * size}
            fill="rgba(49,130,189,0.12)"
            stroke="#3182bd"
            strokeDasharray="4 3"
          />
        )}
      </GraphDraw>
    </div>
  );
}
