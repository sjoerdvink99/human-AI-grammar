// P9 human compose: arrange source_parts* into a collage (composite), then remix.
import { useLayoutEffect, useRef, useState } from 'react';
import { getState, setState, useStore } from '../store.ts';
import { COMPOSER_SIZE, composeComposite, type PlacedPart } from '../compose.ts';
import { innerSvg } from '../svgutil.ts';
import { runRemix } from '../actions.ts';
import type { Sketch } from '../types.ts';

type Drag = { id: string; mode: 'move' | 'scale'; sx: number; sy: number; orig: PlacedPart };

export function RemixComposer() {
  const open = useStore((s) => s.composerOpen);
  const parts = useStore((s) => s.parts);
  const svgs = useStore((s) => s.svgs);
  const sketches = useStore((s) => s.board.sketches);
  const [placed, setPlaced] = useState<PlacedPart[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  // Initial layout: parts on a grid, each scaled to keep its real proportions.
  useLayoutEffect(() => {
    if (!open) return;
    const byId = Object.fromEntries(getState().board.sketches.map((s) => [s.id, s]));
    const cols = Math.ceil(Math.sqrt(parts.length));
    const cell = COMPOSER_SIZE / cols;
    setPlaced(parts.map((p, k) => {
      const s = byId[p.sketchId];
      const pw = p.crop.w * (s?.w ?? 1), ph = p.crop.h * (s?.h ?? 1);
      const k2 = (cell * 0.85) / Math.max(pw, ph);
      return { ...p, x: (k % cols) * cell + 6, y: Math.floor(k / cols) * cell + 6, w: pw * k2, h: ph * k2 };
    }));
  }, [open, parts]);

  if (!open) return null;
  const byId: Record<string, Sketch> = Object.fromEntries(sketches.map((s) => [s.id, s]));

  const toLocal = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * COMPOSER_SIZE, y: ((e.clientY - r.top) / r.height) * COMPOSER_SIZE };
  };
  const start = (e: React.PointerEvent, p: PlacedPart, mode: Drag['mode']) => {
    e.stopPropagation();
    ref.current!.setPointerCapture(e.pointerId);
    const l = toLocal(e);
    setDrag({ id: p.id, mode, sx: l.x, sy: l.y, orig: p });
    setPlaced((ps) => [...ps.filter((q) => q.id !== p.id), p]); // bring to front
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const l = toLocal(e);
    const dx = l.x - drag.sx, dy = l.y - drag.sy;
    setPlaced((ps) => ps.map((q) => {
      if (q.id !== drag.id) return q;
      if (drag.mode === 'move') return { ...q, x: drag.orig.x + dx, y: drag.orig.y + dy };
      const k = Math.max(0.15, (drag.orig.w + dx) / drag.orig.w);
      return { ...q, w: drag.orig.w * k, h: drag.orig.h * k };
    }));
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h3>Compose collage</h3>
        <p className="muted small">Drag parts to arrange them, drag the corner to scale. The model then redraws the collage as one sketch.</p>
        <svg ref={ref} className="composer" viewBox={`0 0 ${COMPOSER_SIZE} ${COMPOSER_SIZE}`} onPointerMove={move} onPointerUp={() => setDrag(null)}>
          <rect width={COMPOSER_SIZE} height={COMPOSER_SIZE} fill="#fff" />
          {placed.map((p) => {
            const s = byId[p.sketchId];
            const svg = s?.svgId ? svgs[s.svgId] : undefined;
            if (!svg) return null;
            const one = composeComposite([p], svgs, byId);
            return (
              <g key={p.id}>
                <g dangerouslySetInnerHTML={{ __html: innerSvg(one) }} />
                <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="transparent" stroke="#ea580c" strokeDasharray="4 3" style={{ cursor: 'move' }}
                  onPointerDown={(e) => start(e, p, 'move')} />
                <rect x={p.x + p.w - 6} y={p.y + p.h - 6} width={12} height={12} fill="#ea580c" style={{ cursor: 'nwse-resize' }}
                  onPointerDown={(e) => start(e, p, 'scale')} />
                <text x={p.x + p.w - 4} y={p.y + 12} fontSize={14} textAnchor="end" fill="#ea580c" style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => { e.stopPropagation(); setPlaced((ps) => ps.filter((q) => q.id !== p.id)); }}>×</text>
              </g>
            );
          })}
        </svg>
        <div className="row">
          <button className="primary" disabled={!placed.length} onClick={() => runRemix(placed)}>Remix into one sketch</button>
          <button onClick={() => setState({ composerOpen: false })}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
