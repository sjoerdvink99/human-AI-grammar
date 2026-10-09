// Process 9: [human compose] the cut-outs r37* into a collage r38, then [tool compose] r39 → [model_1 modify]~ r40.
import { useMemo, useRef, useState } from 'react';
import type { Board, Point } from '../types.ts';
import { svgToDataUrl } from '../svg.ts';
import { renderCollageSvg, type CollagePiece, type Cutout } from '../tools.ts';

const W = 640, H = 420;

function initialPieces(cutouts: Cutout[]): CollagePiece[] {
  return cutouts.map((c, i) => {
    const scale = Math.min(1, 260 / Math.max(c.source.w, c.source.h));
    return { cutout: c, x: 30 + (i % 3) * 200, y: 30 + Math.floor(i / 3) * 140, w: c.source.w * scale, h: c.source.h * scale };
  });
}

interface Props { board: Board; cutouts: Cutout[]; onBlend: (collageSvg: string, w: number, h: number) => void; onClose: () => void; busy: boolean }

export function CollageEditor({ board, cutouts, onBlend, onClose, busy }: Props) {
  const [pieces, setPieces] = useState<CollagePiece[]>(() => initialPieces(cutouts));
  const [drag, setDrag] = useState<{ i: number; start: Point; orig: CollagePiece; resize: boolean } | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const pieceSvgs = useMemo(() => pieces.map((p) => renderCollageSvg(board, [{ ...p, x: 0, y: 0 }], Math.round(p.w), Math.round(p.h))), [board, pieces]);

  const pt = (ev: React.PointerEvent): Point => {
    const svg = ref.current!; const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    const r = p.matrixTransform(svg.getScreenCTM()!.inverse()); return { x: r.x, y: r.y };
  };
  const down = (ev: React.PointerEvent, i: number, resize: boolean) => {
    ev.stopPropagation(); (ev.target as Element).setPointerCapture?.(ev.pointerId);
    // bring to front
    const order = [...pieces]; const [p] = order.splice(i, 1); order.push(p); setPieces(order);
    setDrag({ i: order.length - 1, start: pt(ev), orig: p, resize });
  };
  const move = (ev: React.PointerEvent) => {
    if (!drag) return;
    const p = pt(ev), dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    setPieces((ps) => ps.map((q, j) => j !== drag.i ? q : drag.resize
      ? { ...q, w: Math.max(20, drag.orig.w + dx), h: Math.max(20, drag.orig.h + dx * (drag.orig.h / drag.orig.w)) }
      : { ...q, x: drag.orig.x + dx, y: drag.orig.y + dy }));
  };

  return (
    <div className="modal-backdrop">
      <div className="modal wide">
        <header>
          <h3>Arrange collage <span className="muted">(process 9 — drag pieces, corner to scale)</span></h3>
          <button className="icon" onClick={onClose} disabled={busy}>×</button>
        </header>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="collage-svg" onPointerMove={move} onPointerUp={() => setDrag(null)}>
          <rect width={W} height={H} fill="#fff" />
          {pieces.map((p, i) => (
            <g key={p.cutout.id}>
              <image href={svgToDataUrl(pieceSvgs[i])} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="none" style={{ cursor: 'move' }} onPointerDown={(e) => down(e, i, false)} />
              <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="none" stroke="#94a3b8" strokeDasharray="3 3" pointerEvents="none" />
              <rect x={p.x + p.w - 8} y={p.y + p.h - 8} width={14} height={14} fill="#2563eb" style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => down(e, i, true)} />
            </g>
          ))}
        </svg>
        <footer className="row">
          <span className="muted">{pieces.length} cut-out(s)</span>
          <button className="primary" disabled={busy || !pieces.length} onClick={() => onBlend(renderCollageSvg(board, pieces, W, H), W, H)}>{busy ? 'Blending…' : 'Blend into one image'}</button>
        </footer>
      </div>
    </div>
  );
}
