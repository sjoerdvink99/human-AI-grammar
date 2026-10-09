// Direct-manipulation canvas over an image, in 512×512 image coordinates.
// Used for spatial selections (draw a rectangle: P4 r9*, P8 r20) and spatial layout/compose
// (move & resize boxes that may contain images: P8 overlay r19, P9/P10 layout r25).
import { useRef, useState } from 'react';
import type { Rect, Visual } from '../../shared/types.ts';
import { SIZE } from '../../shared/svg.ts';
import { VisualImg } from './VisualImg.tsx';

export interface BoxItem {
  id: string;
  box: Rect | null;
  color: string;
  label?: string;
  image?: Visual;
}

type Drag =
  | { kind: 'draw'; id: string; x0: number; y0: number }
  | { kind: 'move'; id: string; dx: number; dy: number }
  | { kind: 'resize'; id: string };

export function BoxCanvas({
  background,
  items,
  activeId,
  onChange,
  onActivate,
  size = 512,
  allowDraw = true,
}: {
  background?: Visual | null;
  items: BoxItem[];
  activeId?: string | null;
  onChange: (id: string, box: Rect) => void;
  onActivate?: (id: string) => void;
  size?: number;
  allowDraw?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const scale = SIZE / size;

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(SIZE, (e.clientX - r.left) * scale)),
      y: Math.max(0, Math.min(SIZE, (e.clientY - r.top) * scale)),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (!allowDraw || !activeId) return;
    const p = pos(e);
    ref.current!.setPointerCapture(e.pointerId);
    setDrag({ kind: 'draw', id: activeId, x0: p.x, y0: p.y });
    onChange(activeId, { x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = pos(e);
    const item = items.find((i) => i.id === drag.id);
    if (drag.kind === 'draw') {
      onChange(drag.id, {
        x: Math.min(drag.x0, p.x),
        y: Math.min(drag.y0, p.y),
        w: Math.abs(p.x - drag.x0),
        h: Math.abs(p.y - drag.y0),
      });
    } else if (drag.kind === 'move' && item?.box) {
      const b = item.box;
      onChange(drag.id, {
        ...b,
        x: Math.max(-b.w / 2, Math.min(SIZE - b.w / 2, p.x - drag.dx)),
        y: Math.max(-b.h / 2, Math.min(SIZE - b.h / 2, p.y - drag.dy)),
      });
    } else if (drag.kind === 'resize' && item?.box) {
      onChange(drag.id, { ...item.box, w: Math.max(12, p.x - item.box.x), h: Math.max(12, p.y - item.box.y) });
    }
  };

  const startItem = (e: React.PointerEvent, it: BoxItem, kind: 'move' | 'resize') => {
    e.stopPropagation();
    onActivate?.(it.id);
    if (!it.box) return;
    const p = pos(e);
    ref.current!.setPointerCapture(e.pointerId);
    setDrag(kind === 'move' ? { kind, id: it.id, dx: p.x - it.box.x, dy: p.y - it.box.y } : { kind, id: it.id });
  };

  return (
    <div
      ref={ref}
      className="boxcanvas"
      style={{ width: size, height: size, cursor: allowDraw && activeId ? 'crosshair' : 'default' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={() => setDrag(null)}
    >
      {background ? <VisualImg visual={background} size={size} /> : <div className="emptybg" />}
      {items.map(
        (it) =>
          it.box && (
            <div
              key={it.id}
              className={`box ${it.id === activeId ? 'active' : ''} ${it.image ? 'hasimg' : ''}`}
              style={{
                left: it.box.x / scale,
                top: it.box.y / scale,
                width: it.box.w / scale,
                height: it.box.h / scale,
                borderColor: it.color,
                background: it.image ? 'transparent' : it.color + '33',
              }}
              onPointerDown={(e) => startItem(e, it, 'move')}
            >
              {it.image && <VisualImg visual={it.image} style={{ width: '100%', height: '100%', aspectRatio: 'auto', objectFit: 'fill' }} />}
              {it.label && (
                <span className="boxlabel" style={{ background: it.color }}>
                  {it.label}
                </span>
              )}
              <span className="handle" style={{ background: it.color }} onPointerDown={(e) => startItem(e, it, 'resize')} />
            </div>
          ),
      )}
    </div>
  );
}

export const PALETTE = ['#e4572e', '#17bebb', '#ffc914', '#76b041', '#8e6cef', '#f25f9a', '#2e86de', '#ff8c42'];
