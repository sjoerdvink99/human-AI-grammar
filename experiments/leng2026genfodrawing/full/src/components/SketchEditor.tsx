// The paper canvas: human modify layout (drag/resize boxes), human generate sketch (pen/eraser),
// and Process 5 human select contour_region (brush over outline points).
import { useRef, useState } from 'react';
import { CANVAS_H, CANVAS_W, type Box, type Layout, type Point, type Stroke } from '../types.ts';
import { contourToCanvas } from '../lib/contour.ts';

export type EditorMode = 'move' | 'pen' | 'erase' | 'contour';

interface Props {
  found_object: string;
  layout: Layout;
  onLayoutChange?: (l: Layout) => void;
  strokes?: Stroke[];
  onStrokesChange?: (s: Stroke[]) => void;
  mode?: EditorMode;
  penWidth?: number;
  lockAspect?: number; // object w/h in pixels
  object_contour?: Point[] | null;
  contour_region?: boolean[] | null;
  onRegionChange?: (r: boolean[]) => void;
  showElements?: boolean;
}

type Drag =
  | { kind: 'move'; id: string; start: Point; orig: Box }
  | { kind: 'resize'; id: string; start: Point; orig: Box }
  | { kind: 'pen'; points: Point[] }
  | { kind: 'erase' }
  | { kind: 'contour'; value: boolean };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function SketchEditor(p: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [live, setLive] = useState<Point[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const mode = p.mode ?? 'move';
  const strokes = p.strokes ?? [];

  const toNorm = (e: React.PointerEvent): Point => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM()!.inverse();
    const q = pt.matrixTransform(m);
    return { x: clamp(q.x / CANVAS_W, 0, 1), y: clamp(q.y / CANVAS_H, 0, 1) };
  };

  const objBox = p.layout.find((b) => b.kind === 'object');
  const contourPts = p.object_contour && objBox ? contourToCanvas(p.object_contour, objBox) : null;

  const eraseAt = (pt: Point) => {
    const r = 0.02;
    const next = strokes.filter((s) => !s.points.some((q) => Math.hypot(q.x - pt.x, (q.y - pt.y) * 0.75) < r));
    if (next.length !== strokes.length) p.onStrokesChange?.(next);
  };

  const brushContour = (pt: Point, value: boolean) => {
    if (!contourPts || !p.contour_region) return;
    let changed = false;
    const region = p.contour_region.slice();
    contourPts.forEach((q, i) => {
      if (Math.hypot(q.x - pt.x, (q.y - pt.y) * 0.75) < 0.025 && region[i] !== value) {
        region[i] = value;
        changed = true;
      }
    });
    if (changed) p.onRegionChange?.(region);
  };

  const onDown = (e: React.PointerEvent) => {
    const pt = toNorm(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (mode === 'pen') {
      setDrag({ kind: 'pen', points: [pt] });
      setLive([pt]);
    } else if (mode === 'erase') {
      setDrag({ kind: 'erase' });
      eraseAt(pt);
    } else if (mode === 'contour' && contourPts && p.contour_region) {
      // Start value: toggle of the nearest point.
      let best = 0, bd = Infinity;
      contourPts.forEach((q, i) => {
        const d = Math.hypot(q.x - pt.x, q.y - pt.y);
        if (d < bd) { bd = d; best = i; }
      });
      const value = !p.contour_region[best];
      setDrag({ kind: 'contour', value });
      brushContour(pt, value);
    } else if (mode === 'move') {
      setSelected(null);
    }
  };

  const onBoxDown = (e: React.PointerEvent, b: Box, resize: boolean) => {
    if (mode !== 'move' || !p.onLayoutChange) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setSelected(b.id);
    setDrag({ kind: resize ? 'resize' : 'move', id: b.id, start: toNorm(e), orig: { ...b } });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const pt = toNorm(e);
    if (drag.kind === 'pen') {
      drag.points.push(pt);
      setLive([...drag.points]);
    } else if (drag.kind === 'erase') eraseAt(pt);
    else if (drag.kind === 'contour') brushContour(pt, drag.value);
    else {
      const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
      const o = drag.orig;
      const next = p.layout.map((b) => {
        if (b.id !== drag.id) return b;
        if (drag.kind === 'move') return { ...b, x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h) };
        let w = clamp(o.w + dx, 0.03, 1 - o.x);
        let h = clamp(o.h + dy, 0.03, 1 - o.y);
        if (b.kind === 'object' && p.lockAspect) {
          // keep the object's real aspect ratio (in pixel space)
          h = clamp((w * CANVAS_W) / p.lockAspect / CANVAS_H, 0.03, 1 - o.y);
          w = (h * CANVAS_H * p.lockAspect) / CANVAS_W;
        }
        return { ...b, w, h };
      });
      p.onLayoutChange?.(next);
    }
  };

  const onUp = () => {
    if (drag?.kind === 'pen' && drag.points.length > 0) {
      p.onStrokesChange?.([...strokes, { points: drag.points, width: p.penWidth ?? 3, source: 'hand' }]);
    }
    setDrag(null);
    setLive(null);
  };

  const path = (pts: Point[]) =>
    pts.map((q, i) => `${i ? 'L' : 'M'}${(q.x * CANVAS_W).toFixed(1)} ${(q.y * CANVAS_H).toFixed(1)}`).join(' ');

  return (
    <svg
      ref={svgRef}
      className={`paper mode-${mode}`}
      viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
    >
      <rect width={CANVAS_W} height={CANVAS_H} fill="#fffdf8" />
      {objBox && (
        <image
          href={p.found_object}
          x={objBox.x * CANVAS_W}
          y={objBox.y * CANVAS_H}
          width={objBox.w * CANVAS_W}
          height={objBox.h * CANVAS_H}
          preserveAspectRatio="none"
          opacity={mode === 'contour' ? 0.35 : 0.85}
        />
      )}
      {strokes.map((s, i) => (
        <path
          key={i}
          d={path(s.points)}
          fill="none"
          stroke={s.source === 'contour' ? '#2b5fb8' : '#222'}
          strokeWidth={s.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {live && <path d={path(live)} fill="none" stroke="#222" strokeWidth={p.penWidth ?? 3} strokeLinecap="round" />}
      {p.layout
        .filter((b) => b.kind === 'object' || p.showElements !== false)
        .map((b) => {
          const x = b.x * CANVAS_W, y = b.y * CANVAS_H, w = b.w * CANVAS_W, h = b.h * CANVAS_H;
          const isObj = b.kind === 'object';
          const color = isObj ? '#2b5fb8' : '#d07a2a';
          const interactive = mode === 'move' && !!p.onLayoutChange;
          return (
            <g key={b.id} className={interactive ? 'box interactive' : 'box'} pointerEvents={interactive ? 'all' : 'none'}>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                fill={isObj ? 'transparent' : 'rgba(208,122,42,0.07)'}
                stroke={color}
                strokeWidth={selected === b.id ? 3 : 1.5}
                strokeDasharray={isObj ? '' : '7 5'}
                onPointerDown={(e) => onBoxDown(e, b, false)}
              />
              <text x={x + 4} y={y + 15} fontSize={14} fill={color} pointerEvents="none">
                {isObj ? 'found object' : b.label}
              </text>
              {interactive && (
                <rect
                  className="handle"
                  x={x + w - 7}
                  y={y + h - 7}
                  width={14}
                  height={14}
                  fill={color}
                  onPointerDown={(e) => onBoxDown(e, b, true)}
                />
              )}
            </g>
          );
        })}
      {mode === 'contour' &&
        contourPts &&
        p.contour_region &&
        contourPts.map((q, i) => (
          <circle
            key={i}
            cx={q.x * CANVAS_W}
            cy={q.y * CANVAS_H}
            r={3.2}
            fill={p.contour_region![i] ? '#2b5fb8' : '#fff'}
            stroke="#2b5fb8"
            pointerEvents="none"
          />
        ))}
    </svg>
  );
}
