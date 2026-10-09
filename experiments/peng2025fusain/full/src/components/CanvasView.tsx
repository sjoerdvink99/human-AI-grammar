/**
 * The main canvas (canvas_1). Handles:
 *  - Process 2 [human compose]: move / resize / delete cut-out objects (Move tool, or object pen)
 *  - Process 3 [human modify]: color pen strokes
 *  - Process 4 [human modify]: texture pen strokes
 *  - Process 5 [human modify]: basic pen strokes
 *  - Process 8 [human select]: area selection lassos (generation_regions_1)
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { CANVAS_SIZE, type CanvasDoc, type ObjectItem, type Pen, type Point, type Region, type StrokeItem, type StrokeStyle } from '../types';
import { drawStroke, renderDoc } from '../canvas/render';
import { uid } from '../tools/extract';

interface Props {
  doc: CanvasDoc;
  pen: Pen;
  strokeStyle: StrokeStyle | null; // null when the active pen cannot draw yet
  strokeWidth: number;
  regions: Region[];
  onCommit: (doc: CanvasDoc) => void;
  onRegionsChange: (r: Region[]) => void;
}

const HANDLE = 10;

export function CanvasView({ doc, pen, strokeStyle, strokeWidth, regions, onCommit, onRegionsChange }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [selected, setSelected] = useState<string | null>(null);
  const draftStroke = useRef<Point[] | null>(null);
  const draftRegion = useRef<Point[] | null>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; start: Point; orig: ObjectItem; current: ObjectItem } | null>(null);

  const moveMode = pen === 'move' || pen === 'object';

  const draw = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const d = drag.current;
    const items = d ? doc.items.map((it) => (it.id === d.id ? d.current : it)) : doc.items;
    renderDoc(ctx, { items }, bump);
    if (draftStroke.current && strokeStyle) {
      const s: StrokeItem = { kind: 'stroke', id: 'draft', style: strokeStyle, width: strokeWidth, points: draftStroke.current };
      drawStroke(ctx, s, bump);
    }
    // generation regions overlay (area selection mode)
    const allRegions = draftRegion.current ? [...regions, draftRegion.current] : regions;
    if (allRegions.length) {
      ctx.save();
      for (const r of allRegions) {
        if (r.length < 2) continue;
        ctx.beginPath();
        r.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = pen === 'area' ? 'rgba(236,72,153,0.18)' : 'rgba(236,72,153,0.08)';
        ctx.fill();
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#db2777';
        ctx.stroke();
      }
      ctx.restore();
    }
    // selection handles
    if (moveMode && selected) {
      const o = items.find((it) => it.id === selected);
      if (o && o.kind === 'object') {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(o.x, o.y, o.w, o.h);
        ctx.setLineDash([]);
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(o.x + o.w - HANDLE / 2, o.y + o.h - HANDLE / 2, HANDLE, HANDLE);
        ctx.restore();
      }
    }
  }, [doc, regions, pen, selected, strokeStyle, strokeWidth, moveMode]);

  useEffect(draw);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!moveMode || !selected) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        onCommit({ items: doc.items.filter((it) => it.id !== selected) });
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moveMode, selected, doc, onCommit]);

  const pos = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * CANVAS_SIZE, y: ((e.clientY - r.top) / r.height) * CANVAS_SIZE };
  };

  const hit = (p: Point) => {
    for (let i = doc.items.length - 1; i >= 0; i--) {
      const it = doc.items[i];
      if (it.kind !== 'object') continue;
      if (Math.abs(p.x - (it.x + it.w)) <= HANDLE && Math.abs(p.y - (it.y + it.h)) <= HANDLE) return { it, mode: 'resize' as const };
      if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return { it, mode: 'move' as const };
    }
    return null;
  };

  const selectedObj = doc.items.find((it) => it.id === selected && it.kind === 'object');

  return (
    <div className="canvas-wrap">
      <canvas
        ref={ref}
        className={`main-canvas pen-${pen}`}
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          const p = pos(e);
          if (moveMode) {
            const h = hit(p);
            setSelected(h?.it.id ?? null);
            if (h) drag.current = { id: h.it.id, mode: h.mode, start: p, orig: h.it as ObjectItem, current: h.it as ObjectItem };
          } else if (pen === 'area') {
            draftRegion.current = [p];
          } else if (strokeStyle) {
            draftStroke.current = [p];
          }
          draw();
        }}
        onPointerMove={(e) => {
          const p = pos(e);
          const d = drag.current;
          if (d) {
            const dx = p.x - d.start.x;
            const dy = p.y - d.start.y;
            if (d.mode === 'move') d.current = { ...d.orig, x: d.orig.x + dx, y: d.orig.y + dy };
            else {
              const aspect = d.orig.w / d.orig.h;
              const w = Math.max(12, d.orig.w + dx);
              d.current = { ...d.orig, w, h: w / aspect };
            }
          } else if (draftRegion.current) draftRegion.current.push(p);
          else if (draftStroke.current) draftStroke.current.push(p);
          else return;
          draw();
        }}
        onPointerUp={() => {
          const d = drag.current;
          if (d) {
            drag.current = null;
            if (d.current !== d.orig) onCommit({ items: doc.items.map((it) => (it.id === d.id ? d.current : it)) });
          }
          if (draftRegion.current) {
            const r = draftRegion.current;
            draftRegion.current = null;
            if (r.length > 4) onRegionsChange([...regions, r]);
          }
          if (draftStroke.current && strokeStyle) {
            const pts = draftStroke.current;
            draftStroke.current = null;
            onCommit({ items: [...doc.items, { kind: 'stroke', id: uid(), style: strokeStyle, width: strokeWidth, points: pts }] });
          }
          draw();
        }}
      />
      {moveMode && selectedObj && (
        <div className="object-actions">
          <button
            onClick={() => onCommit({ items: [...doc.items.filter((it) => it.id !== selected), selectedObj] })}
          >
            Bring to front
          </button>
          <button
            onClick={() => onCommit({ items: [selectedObj, ...doc.items.filter((it) => it.id !== selected)] })}
          >
            Send to back
          </button>
          <button
            onClick={() => {
              onCommit({ items: doc.items.filter((it) => it.id !== selected) });
              setSelected(null);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
