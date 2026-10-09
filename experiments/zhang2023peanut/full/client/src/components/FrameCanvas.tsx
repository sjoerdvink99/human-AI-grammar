import { useRef, useState } from 'react';
import type { Box } from '../../../shared/types';

export interface OverlayBox {
  id: string;
  box: Box;
  label: string;
  color: string;
  dashed?: boolean;
  selected?: boolean;
  faint?: boolean;
}

/**
 * A frame with box overlays. Boxes are clickable (human select on the spatial medium) and, in draw
 * mode, a new box can be dragged out on the image (manual_box).
 */
export function FrameCanvas(props: {
  src: string;
  boxes: OverlayBox[];
  onBoxClick?: (id: string) => void;
  drawMode?: boolean;
  onDraw?: (box: Box) => void;
  maxHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(16 / 9);
  const maxH = props.maxHeight ? `${props.maxHeight}px` : '62vh';
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const dragBox = drag && {
    x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0),
  };
  return (
    <div
      ref={ref}
      className={`frame-canvas ${props.drawMode ? 'draw' : ''}`}
      style={{ width: `min(100%, calc(${maxH} * ${aspect}))` }}
      data-testid="frame-canvas"
      onPointerDown={(e) => {
        if (!props.drawMode) return;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        const p = pos(e);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, x1: pos(e).x, y1: pos(e).y })}
      onPointerUp={() => {
        if (drag && dragBox && dragBox.w > 0.01 && dragBox.h > 0.01) props.onDraw?.(dragBox);
        setDrag(null);
      }}
    >
      <img
        src={props.src}
        draggable={false}
        style={{ width: '100%', maxHeight: 'none' }}
        alt="frame"
        onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 16 / 9)}
      />
      {props.boxes.map((b) => (
        <div
          key={b.id}
          className={`ov-box ${b.selected ? 'selected' : ''} ${b.faint ? 'faint' : ''}`}
          style={{
            left: `${b.box.x * 100}%`, top: `${b.box.y * 100}%`, width: `${b.box.w * 100}%`, height: `${b.box.h * 100}%`,
            borderColor: b.color, borderStyle: b.dashed ? 'dashed' : 'solid',
            pointerEvents: props.drawMode || !props.onBoxClick ? 'none' : 'auto',
          }}
          onClick={(e) => { e.stopPropagation(); props.onBoxClick?.(b.id); }}
          data-testid={`box-${b.id}`}
        >
          {b.label && <span className="ov-label" style={{ background: b.color }}>{b.label}</span>}
        </div>
      ))}
      {dragBox && (
        <div className="ov-box drawing" style={{ left: `${dragBox.x * 100}%`, top: `${dragBox.y * 100}%`, width: `${dragBox.w * 100}%`, height: `${dragBox.h * 100}%` }} />
      )}
    </div>
  );
}

export const SOURCE_COLORS: Record<string, string> = {
  keyframe: '#22c55e',
  manual: '#16a34a',
  interpolated: '#38bdf8',
  predicted: '#a78bfa',
  'next-frame': '#f59e0b',
  edited: '#ec4899',
};
