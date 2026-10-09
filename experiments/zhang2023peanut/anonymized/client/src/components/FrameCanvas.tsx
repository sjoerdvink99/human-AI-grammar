// Shows r4 with spatial overlays: suggestions r10* (selectable → r11), annotations r14 on this frame,
// and in draw mode lets the human drag a box (r16).
import { useRef, useState } from 'react';
import type { Annotation, Box, Proposal } from '../../../shared/types';
import { colorFor } from '../colors';

interface Props {
  src: string;
  aspect: number; // width / height
  suggestions: Proposal[];
  annotations: Annotation[];
  overlays?: { box: Box; label: string; key: string }[];
  pickedId?: string | null;
  onPick?: (p: Proposal) => void;
  drawMode?: boolean;
  drawn?: Box | null;
  onDraw?: (b: Box) => void;
}

export function FrameCanvas({ src, aspect, suggestions, annotations, overlays = [], pickedId, onPick, drawMode, drawn, onDraw }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const pt = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const dragBox = drag && { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };

  return (
    <div className="frame-canvas" style={{ aspectRatio: String(aspect) }}>
      <img src={src} alt="current frame" draggable={false} />
      <svg
        ref={svgRef}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        className={drawMode ? 'drawing' : ''}
        onPointerDown={(e) => { if (!drawMode) return; const p = pt(e); (e.target as Element).setPointerCapture?.(e.pointerId); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
        onPointerMove={(e) => { if (drag) { const p = pt(e); setDrag({ ...drag, x1: p.x, y1: p.y }); } }}
        onPointerUp={() => { if (dragBox && dragBox.w > 0.01 && dragBox.h > 0.01) onDraw?.(dragBox); setDrag(null); }}
      >
        {overlays.map((o) => (
          <rect key={o.key} x={o.box.x} y={o.box.y} width={o.box.w} height={o.box.h} className="overlay" style={{ stroke: colorFor(o.label) }} />
        ))}
        {annotations.map((a) => (
          <rect key={a.id} x={a.box.x} y={a.box.y} width={a.box.w} height={a.box.h} className="annotation" style={{ stroke: colorFor(a.label) }} />
        ))}
        {suggestions.map((p) => (
          <rect
            key={p.id} x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h}
            className={`suggestion ${pickedId === p.id ? 'picked' : ''}`}
            style={{ stroke: colorFor(p.label ?? '') }}
            onClick={(e) => { if (!drawMode) { e.stopPropagation(); onPick?.(p); } }}
          />
        ))}
        {drawn && !dragBox && <rect x={drawn.x} y={drawn.y} width={drawn.w} height={drawn.h} className="drawn" />}
        {dragBox && <rect x={dragBox.x} y={dragBox.y} width={dragBox.w} height={dragBox.h} className="drawn" />}
      </svg>
      <div className="tags">
        {annotations.map((a) => (
          <span key={a.id} className="tag solid" style={{ left: `${a.box.x * 100}%`, top: `${a.box.y * 100}%`, background: colorFor(a.label) }}>{a.label}</span>
        ))}
        {overlays.map((o) => (
          <span key={o.key} className="tag solid" style={{ left: `${o.box.x * 100}%`, top: `${o.box.y * 100}%`, background: colorFor(o.label) }}>{o.label}</span>
        ))}
        {suggestions.map((p) => (
          <span key={p.id} className={`tag ${pickedId === p.id ? 'picked' : ''}`} style={{ left: `${p.box.x * 100}%`, top: `${(p.box.y + p.box.h) * 100}%`, borderColor: colorFor(p.label ?? '') }}>
            {p.label} · {Math.round((p.score ?? 0) * 100)}%
          </span>
        ))}
      </div>
    </div>
  );
}
