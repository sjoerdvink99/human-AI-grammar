// The main view of the board artifact (r1 / r13 / …) and all spatial interactions on it:
// element compose (P1), region selection (r4, r14, r33, r47, r19, r24, r37*), layout boxes (r9),
// sketches (r15, r29), and move/resize targets (r20, r25).
import { useRef, useState } from 'react';
import type { Board, BoardElement, Point, Rect, Stroke } from '../types.ts';
import { svgToDataUrl } from '../svg.ts';
import { currentSrc, normRect } from '../tools.ts';

export type CanvasTool = 'elements' | 'rect' | 'rects' | 'strokes' | 'rect+strokes' | 'rect+move' | 'rect+resize' | 'none';
export interface Draft { rects: Rect[]; strokes: Stroke[]; target?: Rect }
export const emptyDraft = (): Draft => ({ rects: [], strokes: [] });

interface Props {
  board: Board;
  tool: CanvasTool;
  draft: Draft;
  setDraft: (d: Draft) => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onElementChange: (id: string, patch: Partial<BoardElement>, label: string) => void;
  pending: Rect[];
  highlight?: (e: BoardElement) => boolean;
  rectColor?: string;
}

type Drag =
  | { kind: 'move-el'; id: string; start: Point; orig: Rect }
  | { kind: 'resize-el'; id: string; start: Point; orig: Rect }
  | { kind: 'rect'; start: Point; append: boolean }
  | { kind: 'stroke' }
  | { kind: 'move-target'; start: Point; orig: Rect }
  | { kind: 'resize-target'; start: Point; orig: Rect };

export function ElementView({ e }: { e: BoardElement }) {
  if (e.kind === 'text') {
    const lines = e.text.split('\n');
    return (
      <text x={e.x} y={e.y + e.fontSize} fontSize={e.fontSize} fill={e.color} fontFamily="Inter, system-ui, sans-serif" fontWeight={e.fontSize > 40 ? 700 : 500}>
        {lines.map((l, i) => <tspan key={i} x={e.x} dy={i ? e.fontSize * 1.2 : 0}>{l}</tspan>)}
      </text>
    );
  }
  if (e.kind === 'shape') {
    return e.shape === 'rect'
      ? <rect x={e.x} y={e.y} width={e.w} height={e.h} fill={e.fill} rx={6} />
      : <ellipse cx={e.x + e.w / 2} cy={e.y + e.h / 2} rx={e.w / 2} ry={e.h / 2} fill={e.fill} />;
  }
  const src = currentSrc(e);
  return <image href={e.format === 'svg' ? svgToDataUrl(src) : src} x={e.x} y={e.y} width={e.w} height={e.h} preserveAspectRatio="none" />;
}

export const strokePath = (s: Stroke) => s.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

export function BoardCanvas(props: Props) {
  const { board, tool, draft, setDraft, selectedId, onSelect, onElementChange, pending } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [liveRect, setLiveRect] = useState<Rect | null>(null);
  const [liveStroke, setLiveStroke] = useState<Stroke | null>(null);

  const toBoard = (ev: React.PointerEvent): Point => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: Math.max(0, Math.min(board.width, p.x)), y: Math.max(0, Math.min(board.height, p.y)) };
  };

  const onDown = (ev: React.PointerEvent, el?: BoardElement, handle = false) => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    const p = toBoard(ev);
    if (tool === 'elements') {
      if (!el) { onSelect(null); return; }
      onSelect(el.id);
      setDrag({ kind: handle ? 'resize-el' : 'move-el', id: el.id, start: p, orig: { x: el.x, y: el.y, w: el.w, h: el.h } });
      return;
    }
    const hasRect = draft.rects.length > 0;
    if (tool === 'rect' || tool === 'rects' || ((tool === 'rect+strokes' || tool === 'rect+move' || tool === 'rect+resize') && !hasRect)) {
      setDrag({ kind: 'rect', start: p, append: tool === 'rects' });
      setLiveRect({ x: p.x, y: p.y, w: 0, h: 0 });
    } else if (tool === 'strokes' || tool === 'rect+strokes') {
      setDrag({ kind: 'stroke' });
      setLiveStroke([p]);
    } else if (tool === 'rect+move' && draft.target) {
      setDrag({ kind: 'move-target', start: p, orig: draft.target });
    } else if (tool === 'rect+resize' && draft.target && handle) {
      setDrag({ kind: 'resize-target', start: p, orig: draft.target });
    }
  };

  const onMove = (ev: React.PointerEvent) => {
    if (!drag) return;
    const p = toBoard(ev);
    switch (drag.kind) {
      case 'move-el': {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        onElementChange(drag.id, { x: Math.round(drag.orig.x + dx), y: Math.round(drag.orig.y + dy) }, 'move element');
        break;
      }
      case 'resize-el': {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        onElementChange(drag.id, { w: Math.max(16, Math.round(drag.orig.w + dx)), h: Math.max(16, Math.round(drag.orig.h + dy)) }, 'resize element');
        break;
      }
      case 'rect': setLiveRect(normRect(drag.start, p)); break;
      case 'stroke': setLiveStroke((s) => (s ? [...s, p] : [p])); break;
      case 'move-target': setDraft({ ...draft, target: { ...drag.orig, x: drag.orig.x + p.x - drag.start.x, y: drag.orig.y + p.y - drag.start.y } }); break;
      case 'resize-target': setDraft({ ...draft, target: { ...drag.orig, w: Math.max(8, drag.orig.w + p.x - drag.start.x), h: Math.max(8, drag.orig.h + p.y - drag.start.y) } }); break;
    }
  };

  const onUp = () => {
    if (drag?.kind === 'rect' && liveRect && liveRect.w > 6 && liveRect.h > 6) {
      const rects = drag.append ? [...draft.rects, liveRect] : [liveRect];
      setDraft({ ...draft, rects, target: tool === 'rect+move' || tool === 'rect+resize' ? { ...liveRect } : draft.target });
    }
    if (drag?.kind === 'stroke' && liveStroke && liveStroke.length > 1) setDraft({ ...draft, strokes: [...draft.strokes, liveStroke] });
    setDrag(null); setLiveRect(null); setLiveStroke(null);
  };

  const selected = board.elements.find((e) => e.id === selectedId);
  const rc = props.rectColor ?? '#2563eb';
  const cursor = tool === 'elements' ? 'default' : tool === 'none' ? 'default' : 'crosshair';

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={`0 0 ${board.width} ${board.height}`}
      style={{ cursor }}
      onPointerDown={(e) => onDown(e)}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <rect width={board.width} height={board.height} fill={board.background} />
      {board.elements.map((e) => (
        <g key={e.id} onPointerDown={tool === 'elements' ? (ev) => onDown(ev, e) : undefined} style={{ cursor: tool === 'elements' ? 'move' : undefined }}>
          <ElementView e={e} />
          {props.highlight?.(e) && <rect x={e.x} y={e.y} width={e.w} height={e.h} fill="none" stroke="#a855f7" strokeDasharray="4 4" strokeWidth={2} pointerEvents="none" />}
        </g>
      ))}
      {pending.map((r, i) => (
        <g key={`p${i}`} pointerEvents="none">
          <rect x={r.x} y={r.y} width={r.w} height={r.h} className="pending" />
          <text x={r.x + r.w / 2} y={r.y + r.h / 2} textAnchor="middle" fontSize={16} fill="#334155">generating…</text>
        </g>
      ))}
      {tool === 'elements' && selected && (
        <g>
          <rect x={selected.x} y={selected.y} width={selected.w} height={selected.h} fill="none" stroke="#2563eb" strokeWidth={2} pointerEvents="none" />
          <rect x={selected.x + selected.w - 7} y={selected.y + selected.h - 7} width={14} height={14} fill="#2563eb" style={{ cursor: 'nwse-resize' }} onPointerDown={(ev) => onDown(ev, selected, true)} />
        </g>
      )}
      {draft.rects.map((r, i) => (
        <g key={`r${i}`} pointerEvents="none">
          <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={`${rc}14`} stroke={rc} strokeWidth={2} strokeDasharray="6 4" />
          {draft.rects.length > 1 && <text x={r.x + 6} y={r.y + 18} fontSize={14} fill={rc}>{i + 1}</text>}
        </g>
      ))}
      {draft.target && (tool === 'rect+move' || tool === 'rect+resize') && (
        <g>
          <line x1={draft.rects[0]?.x + draft.rects[0]?.w / 2} y1={draft.rects[0]?.y + draft.rects[0]?.h / 2} x2={draft.target.x + draft.target.w / 2} y2={draft.target.y + draft.target.h / 2} stroke="#ea580c" strokeWidth={2} pointerEvents="none" />
          <rect x={draft.target.x} y={draft.target.y} width={draft.target.w} height={draft.target.h} fill="#ea580c22" stroke="#ea580c" strokeWidth={2} style={{ cursor: tool === 'rect+move' ? 'move' : 'default' }} onPointerDown={tool === 'rect+move' ? (ev) => onDown(ev) : undefined} />
          {tool === 'rect+resize' && <rect x={draft.target.x + draft.target.w - 8} y={draft.target.y + draft.target.h - 8} width={16} height={16} fill="#ea580c" style={{ cursor: 'nwse-resize' }} onPointerDown={(ev) => onDown(ev, undefined, true)} />}
        </g>
      )}
      {[...draft.strokes, ...(liveStroke ? [liveStroke] : [])].map((s, i) => (
        <path key={`s${i}`} d={strokePath(s)} fill="none" stroke="#dc2626" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
      ))}
      {liveRect && <rect x={liveRect.x} y={liveRect.y} width={liveRect.w} height={liveRect.h} fill="none" stroke={rc} strokeWidth={2} pointerEvents="none" />}
    </svg>
  );
}
