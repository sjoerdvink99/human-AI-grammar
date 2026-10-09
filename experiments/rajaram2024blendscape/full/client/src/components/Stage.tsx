// The main view: owns blended_scene (live composition) and the direct-manipulation affordances
// for video_layout (process 6, human modify) and edit_region (process 5, human select).
import { useEffect, useRef } from 'react';
import { participantRect } from '../../../shared/geometry';
import type { Rect, VideoLayout } from '../../../shared/types';
import { STAGE_H, STAGE_W } from '../../../shared/types';
import { drawScene } from '../render';
import { store, useStore } from '../store';

export type StageMode = 'layout' | 'region';

interface Props {
  mode: StageMode;
  region: Rect | null;
  onRegion: (r: Rect | null) => void;
  /** Called when a drag/scale gesture ends (human modify finished). */
  onLayoutCommitted: (layout: VideoLayout, movedId: string) => void;
  showSegments: boolean;
  canvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
}

export function Stage({ mode, region, onRegion, onLayoutCommitted, showSegments, canvasRef }: Props) {
  const s = useStore();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ mode, region, showSegments, drag: null as null | { id: string; dx: number; dy: number }, regionStart: null as null | [number, number], hover: null as string | null });
  live.current.mode = mode;
  live.current.region = region;
  live.current.showSegments = showSegments;

  useEffect(() => {
    let raf = 0;
    const ctx = ref.current!.getContext('2d')!;
    const frame = () => {
      const room = store.room;
      drawScene(ctx, { environment: room.environment?.png ?? null, layout: room.layout, foreground: room.foreground, backgrounds: room.backgrounds, showBackgroundsWhenEmpty: true });
      const L = live.current;
      // Participant handles (layout mode).
      if (L.mode === 'layout') {
        for (const p of room.participants) {
          const pl = room.layout[p.id];
          if (!pl) continue;
          const r = participantRect(pl);
          const active = L.hover === p.id || L.drag?.id === p.id;
          ctx.strokeStyle = active ? p.color : 'rgba(255,255,255,0.18)';
          ctx.lineWidth = active ? 2 : 1;
          ctx.setLineDash(active ? [] : [4, 4]);
          ctx.strokeRect(r.x * STAGE_W, r.y * STAGE_H, r.w * STAGE_W, r.h * STAGE_H);
          ctx.setLineDash([]);
          ctx.font = '600 13px system-ui';
          const label = p.name;
          const tw = ctx.measureText(label).width;
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(pl.x * STAGE_W - tw / 2 - 6, pl.y * STAGE_H - 22, tw + 12, 18);
          ctx.fillStyle = '#fff';
          ctx.fillText(label, pl.x * STAGE_W - tw / 2, pl.y * STAGE_H - 9);
        }
      }
      if (L.showSegments) {
        for (const f of room.foreground) {
          ctx.beginPath();
          f.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * STAGE_W, y * STAGE_H) : ctx.moveTo(x * STAGE_W, y * STAGE_H)));
          ctx.closePath();
          ctx.fillStyle = 'rgba(0,200,255,0.15)';
          ctx.fill();
          ctx.strokeStyle = '#0cf';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#0cf';
          ctx.font = '12px system-ui';
          ctx.fillText(f.label, f.points[0][0] * STAGE_W + 4, f.points[0][1] * STAGE_H + 14);
        }
      }
      if (L.mode === 'region' && L.region) {
        const r = L.region;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.rect(0, 0, STAGE_W, STAGE_H);
        ctx.rect(r.x * STAGE_W, r.y * STAGE_H, r.w * STAGE_W, r.h * STAGE_H);
        ctx.fill('evenodd');
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x * STAGE_W, r.y * STAGE_H, r.w * STAGE_W, r.h * STAGE_H);
        ctx.setLineDash([]);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toNorm = (e: React.PointerEvent | React.WheelEvent): [number, number] => {
    const b = ref.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  };

  const hit = (x: number, y: number): string | null => {
    const ids = Object.keys(store.room.layout).sort((a, b) => store.room.layout[b].y - store.room.layout[a].y);
    for (const id of ids) {
      const r = participantRect(store.room.layout[id]);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return id;
    }
    return null;
  };

  const lastSend = useRef(0);
  const wheelTimer = useRef(0);
  const onDown = (e: React.PointerEvent) => {
    const [x, y] = toNorm(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    if (mode === 'region') {
      live.current.regionStart = [x, y];
      onRegion(null);
      return;
    }
    const id = hit(x, y);
    if (id) {
      const p = store.room.layout[id];
      live.current.drag = { id, dx: p.x - x, dy: p.y - y };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const [x, y] = toNorm(e);
    const L = live.current;
    if (mode === 'region' && L.regionStart) {
      const [sx, sy] = L.regionStart;
      onRegion({ x: Math.max(0, Math.min(sx, x)), y: Math.max(0, Math.min(sy, y)), w: Math.min(1, Math.abs(x - sx)), h: Math.min(1, Math.abs(y - sy)) });
      return;
    }
    if (L.drag) {
      const layout = { ...store.room.layout, [L.drag.id]: { ...store.room.layout[L.drag.id], x: x + L.drag.dx, y: Math.min(1.2, y + L.drag.dy) } };
      if (performance.now() - lastSend.current > 60) { store.setLayout(layout); lastSend.current = performance.now(); }
      else { store.room = { ...store.room, layout }; }
    } else {
      L.hover = mode === 'layout' ? hit(x, y) : null;
    }
  };
  const onUp = () => {
    const L = live.current;
    if (L.regionStart) {
      L.regionStart = null;
      if (L.region && (L.region.w < 0.02 || L.region.h < 0.02)) onRegion(null);
    }
    if (L.drag) {
      const id = L.drag.id;
      L.drag = null;
      onLayoutCommitted(store.room.layout, id);
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    if (mode !== 'layout') return;
    const [x, y] = toNorm(e);
    const id = hit(x, y);
    if (!id) return;
    const p = store.room.layout[id];
    const scale = Math.max(0.12, Math.min(1.1, p.scale * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
    const layout = { ...store.room.layout, [id]: { ...p, scale } };
    store.setLayout(layout);
    clearTimeout(wheelTimer.current);
    wheelTimer.current = window.setTimeout(() => onLayoutCommitted(store.room.layout, id), 400);
  };

  return (
    <div className="stage-wrap">
      <canvas
        ref={(el) => { ref.current = el; if (canvasRef) canvasRef.current = el; }}
        width={STAGE_W}
        height={STAGE_H}
        className={`stage mode-${mode}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onWheel={onWheel}
      />
      {s.room.busy && <div className="busy-banner"><span className="spinner" /> {s.room.busy}</div>}
      {!s.room.participants.length && <div className="empty-hint">Join the meeting with a camera or a file to begin.</div>}
    </div>
  );
}
