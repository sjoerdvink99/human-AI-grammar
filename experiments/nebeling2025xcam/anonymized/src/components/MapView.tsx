import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { BrushSelection, ContourSet, NavigationGesture, PointInstruction, Terrain, ViewSpec, Bookmark } from '../design/types';
import { camera, translateBookmark, translateView } from '../render/render';
import { elevAt } from '../data/terrain';

export type MapMode = 'navigate' | 'brush' | 'landform';

interface Props {
  terrain: Terrain;
  spec: ViewSpec; // r2 (current version)
  contours: ContourSet | null;
  mode: MapMode;
  /** When set, the main view shows a recommended bookmark (P7 → r4_7) instead of r2. */
  showingBookmark: Bookmark | null;
  onBrush: (r5: BrushSelection) => void; // P2 human select
  onPoint: (r6: PointInstruction) => void; // P3 human specify
  onNavigate: (r11: NavigationGesture, continuous: boolean) => void; // P5 human specify
  onLeaveBookmark: () => void;
}

export interface MapViewHandle {
  canvas: HTMLCanvasElement | null;
}

/** Main view: owns the r4 canvas and turns pointer input into r5, r6, r11. */
export const MapView = forwardRef<MapViewHandle, Props>(function MapView(props, ref) {
  const { terrain, spec, contours, mode, showingBookmark } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; e: number } | null>(null);
  const drag = useRef<{ kind: 'pan' | 'brush'; lastX: number; lastY: number; startX: number; startY: number; moved: boolean } | null>(null);

  useImperativeHandle(ref, () => ({
    get canvas() {
      return canvasRef.current;
    },
  }));

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: Math.max(300, Math.floor(r.width)), h: Math.max(240, Math.floor(r.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // [tool_1 translate] → r4
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (showingBookmark) translateBookmark(c, terrain, showingBookmark, spec);
    else translateView(c, terrain, spec, { contours });
    if (brush) {
      const ctx = c.getContext('2d')!;
      ctx.save();
      ctx.fillStyle = 'rgba(80,160,255,0.18)';
      ctx.strokeStyle = '#4aa3ff';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      const x = Math.min(brush.x0, brush.x1), y = Math.min(brush.y0, brush.y1);
      ctx.fillRect(x, y, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
      ctx.strokeRect(x, y, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
      ctx.restore();
    }
  }, [terrain, spec, contours, size, brush, showingBookmark]);

  const cam = () => camera(terrain, spec, size.w, size.h);
  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const leaveBookmarkIfShown = () => {
    if (showingBookmark) {
      props.onLeaveBookmark();
      return true;
    }
    return false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (leaveBookmarkIfShown()) return;
    const [x, y] = local(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    if (mode === 'landform' || e.altKey) {
      const [tx, ty] = cam().toTerrain(x, y);
      props.onPoint({ x: tx, y: ty });
      return;
    }
    const kind = mode === 'brush' || e.shiftKey ? 'brush' : 'pan';
    drag.current = { kind, lastX: x, lastY: y, startX: x, startY: y, moved: false };
    if (kind === 'brush') setBrush({ x0: x, y0: y, x1: x, y1: y });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const [x, y] = local(e);
    const [tx, ty] = cam().toTerrain(x, y);
    if (tx >= 0 && ty >= 0 && tx < terrain.width && ty < terrain.height) setHover({ x: tx, y: ty, e: elevAt(terrain, tx, ty) });
    else setHover(null);
    const d = drag.current;
    if (!d) return;
    d.moved = true;
    if (d.kind === 'brush') {
      setBrush({ x0: d.startX, y0: d.startY, x1: x, y1: y });
    } else {
      const s = cam().scale;
      props.onNavigate({ dx: (x - d.lastX) / s, dy: (y - d.lastY) / s, zoomFactor: 1, anchorX: 0, anchorY: 0 }, true);
      d.lastX = x;
      d.lastY = y;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'brush') {
      const [x, y] = local(e);
      setBrush(null);
      if (Math.abs(x - d.startX) > 6 && Math.abs(y - d.startY) > 6) {
        const c = cam();
        const [x0, y0] = c.toTerrain(d.startX, d.startY);
        const [x1, y1] = c.toTerrain(x, y);
        props.onBrush({ x0, y0, x1, y1 });
      }
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (leaveBookmarkIfShown()) return;
    const [x, y] = local(e);
    const [ax, ay] = cam().toTerrain(x, y);
    props.onNavigate({ dx: 0, dy: 0, zoomFactor: Math.exp(-e.deltaY * 0.0015), anchorX: ax, anchorY: ay }, true);
  };

  const cursor = mode === 'navigate' ? (drag.current ? 'grabbing' : 'grab') : 'crosshair';

  return (
    <div className="map-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        width={size.w}
        height={size.h}
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onWheel={onWheel}
      />
      {showingBookmark && (
        <div className="map-banner">
          Recommended view: <b>{showingBookmark.name}</b>
          <button onClick={props.onLeaveBookmark}>Back to working view</button>
        </div>
      )}
      <div className="map-readout">
        {hover ? `x ${hover.x.toFixed(0)} · y ${hover.y.toFixed(0)} · ${Math.round(hover.e)} m` : '—'} · zoom {spec.zoom.toFixed(2)}×
      </div>
    </div>
  );
});
