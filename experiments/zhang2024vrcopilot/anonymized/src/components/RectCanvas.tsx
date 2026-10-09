// Direct-manipulation canvas used for both the scene (spatial artifact) and the layout.
// Supports: select / shift-select / marquee (selection spatial), move + resize (human modify),
// drawing a region (selection spatial), and drops from the library (human compose).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SCENE_H, SCENE_W, type Rect } from '../../shared/types.ts';
import { normRect } from '../tools.ts';

type Item = Rect & { id: string };
type Drag =
  | { kind: 'move'; start: Pt; orig: Map<string, Rect> }
  | { kind: 'resize'; id: string; start: Pt; orig: Rect }
  | { kind: 'region' | 'marquee'; start: Pt; cur: Pt };
type Pt = { x: number; y: number };

export interface RectCanvasProps<T extends Item> {
  items: T[];
  renderItem: (item: T, selected: boolean) => ReactNode;
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onChange: (items: T[]) => void;
  onDelete?: (ids: string[]) => void;
  tool: 'select' | 'region';
  region: Rect | null;
  onRegion: (r: Rect | null) => void;
  onDropData?: (data: DataTransfer, at: Pt) => void;
  background?: string;
  emptyHint?: string;
  busy?: string | null;
}

export function RectCanvas<T extends Item>(p: RectCanvasProps<T>) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draft, setDraft] = useState<T[] | null>(null);
  const items = draft ?? p.items;

  const toScene = (e: { clientX: number; clientY: number }): Pt => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: pt.x, y: pt.y };
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && p.selectedIds.length && p.onDelete) {
        e.preventDefault();
        p.onDelete(p.selectedIds);
      }
      if (e.key === 'Escape') { p.onSelect([]); p.onRegion(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  const downItem = (e: React.PointerEvent, it: T) => {
    if (p.tool === 'region') return;
    e.stopPropagation();
    let ids = p.selectedIds;
    if (e.shiftKey) ids = ids.includes(it.id) ? ids.filter((i) => i !== it.id) : [...ids, it.id];
    else if (!ids.includes(it.id)) ids = [it.id];
    p.onSelect(ids);
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ kind: 'move', start: toScene(e), orig: new Map(p.items.filter((i) => ids.includes(i.id)).map((i) => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h }])) });
  };

  const downHandle = (e: React.PointerEvent, it: T) => {
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ kind: 'resize', id: it.id, start: toScene(e), orig: { x: it.x, y: it.y, w: it.w, h: it.h } });
  };

  const downBg = (e: React.PointerEvent) => {
    svg.current!.setPointerCapture(e.pointerId);
    const pt = toScene(e);
    if (p.tool === 'region') setDrag({ kind: 'region', start: pt, cur: pt });
    else {
      if (!e.shiftKey) p.onSelect([]);
      setDrag({ kind: 'marquee', start: pt, cur: pt });
    }
  };

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const pt = toScene(e);
    if (drag.kind === 'move') {
      const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
      setDraft(p.items.map((i) => { const o = drag.orig.get(i.id); return o ? { ...i, x: o.x + dx, y: o.y + dy } : i; }));
    } else if (drag.kind === 'resize') {
      const w = Math.max(10, drag.orig.w + pt.x - drag.start.x), h = Math.max(10, drag.orig.h + pt.y - drag.start.y);
      setDraft(p.items.map((i) => (i.id === drag.id ? { ...i, w, h } : i)));
    } else setDrag({ ...drag, cur: pt });
  };

  const up = () => {
    if (!drag) return;
    if (draft) p.onChange(draft);
    if (drag.kind === 'region') {
      const r = normRect(drag.start, drag.cur);
      p.onRegion(r.w > 8 && r.h > 8 ? r : null);
    }
    if (drag.kind === 'marquee') {
      const r = normRect(drag.start, drag.cur);
      if (r.w > 4 && r.h > 4) {
        const hit = p.items.filter((i) => i.x < r.x + r.w && i.x + i.w > r.x && i.y < r.y + r.h && i.y + i.h > r.y).map((i) => i.id);
        p.onSelect(Array.from(new Set([...p.selectedIds, ...hit])));
      }
    }
    setDraft(null);
    setDrag(null);
  };

  const live = drag && (drag.kind === 'region' || drag.kind === 'marquee') ? normRect(drag.start, drag.cur) : null;

  return (
    <div className="canvas-wrap"
      onDragOver={(e) => { if (p.onDropData) e.preventDefault(); }}
      onDrop={(e) => { if (p.onDropData) { e.preventDefault(); p.onDropData(e.dataTransfer, toScene(e)); } }}>
      <svg ref={svg} className={`canvas tool-${p.tool}`} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} onPointerDown={downBg} onPointerMove={move} onPointerUp={up}>
        <rect width={SCENE_W} height={SCENE_H} fill={p.background ?? '#fff'} />
        {items.map((it) => {
          const sel = p.selectedIds.includes(it.id);
          return (
            <g key={it.id} onPointerDown={(e) => downItem(e, it)} style={{ cursor: p.tool === 'select' ? 'move' : 'crosshair' }}>
              {p.renderItem(it, sel)}
              <rect x={it.x} y={it.y} width={it.w} height={it.h} fill="transparent" stroke={sel ? '#2563eb' : 'none'} strokeWidth={2} strokeDasharray={sel ? '6 4' : undefined} />
              {sel && p.tool === 'select' && (
                <rect className="handle" x={it.x + it.w - 7} y={it.y + it.h - 7} width={14} height={14} onPointerDown={(e) => downHandle(e, it)} />
              )}
            </g>
          );
        })}
        {p.region && !live && <rect className="region" x={p.region.x} y={p.region.y} width={p.region.w} height={p.region.h} />}
        {live && <rect className={drag!.kind === 'region' ? 'region' : 'marquee'} x={live.x} y={live.y} width={live.w} height={live.h} />}
        {!items.length && p.emptyHint && <text x={SCENE_W / 2} y={SCENE_H / 2} textAnchor="middle" className="hint">{p.emptyHint}</text>}
      </svg>
      {p.busy && <div className="busy"><span className="spinner" />{p.busy}</div>}
    </div>
  );
}
