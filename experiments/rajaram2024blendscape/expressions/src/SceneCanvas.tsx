// The live scene: tool_1 compose of environment + participants (by video_layout) + foreground objects.
// Also hosts the direct-manipulation interactions on the scene:
//  - mode "layout": drag/resize participant slots (P2/P3 specify video_layout, P6 human modify)
//  - mode "region": drag a rectangle (P5 human select edit_region)
import { useEffect, useRef, useState } from 'react';
import { composeScene, loadImage } from './tools';
import { SCENE_H, SCENE_W, type FgObject, type Participant, type Region, type VideoLayout } from './types';

export type SceneMode = 'view' | 'layout' | 'region';

interface Props {
  environment: string | null;
  participants: Participant[];
  layout: VideoLayout;
  foreground: FgObject[];
  showForeground: boolean;
  mode: SceneMode;
  region: Region | null;
  onLayoutDraft?: (l: VideoLayout) => void; // while dragging (video_layout_2)
  onLayoutCommit?: (l: VideoLayout) => void; // on release (-> tool_1 modify)
  onRegion?: (r: Region | null) => void;
  label: string;
}

type Drag =
  | { kind: 'move' | 'resize'; id: string; startX: number; startY: number; orig: VideoLayout }
  | { kind: 'region'; startX: number; startY: number };

export function SceneCanvas(p: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const envImg = useRef<HTMLImageElement | null>(null);
  const live = useRef(p);
  live.current = p;
  const drag = useRef<Drag | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!p.environment) envImg.current = null;
    else loadImage(p.environment).then((img) => !cancelled && (envImg.current = img));
    return () => {
      cancelled = true;
    };
  }, [p.environment]);

  useEffect(() => {
    let raf = 0;
    const ctx = ref.current!.getContext('2d')!;
    const loop = () => {
      const q = live.current;
      composeScene(ctx, envImg.current, q.participants, q.layout, q.showForeground ? q.foreground : []);
      if (q.mode === 'layout') {
        ctx.lineWidth = 2;
        for (const s of q.layout) {
          ctx.strokeStyle = s.participantId === hover ? '#ffd166' : 'rgba(255,255,255,0.7)';
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(s.x * SCENE_W, s.y * SCENE_H, s.w * SCENE_W, s.h * SCENE_H);
          ctx.setLineDash([]);
          ctx.fillStyle = '#ffd166';
          ctx.fillRect((s.x + s.w) * SCENE_W - 14, (s.y + s.h) * SCENE_H - 14, 14, 14);
          const name = q.participants.find((x) => x.id === s.participantId)?.name ?? '';
          ctx.font = '600 16px system-ui';
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(s.x * SCENE_W, s.y * SCENE_H, ctx.measureText(name).width + 12, 24);
          ctx.fillStyle = '#fff';
          ctx.fillText(name, s.x * SCENE_W + 6, s.y * SCENE_H + 17);
        }
      }
      if (q.region) {
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.strokeRect(q.region.x, q.region.y, q.region.w, q.region.h);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(0,229,255,0.12)';
        ctx.fillRect(q.region.x, q.region.y, q.region.w, q.region.h);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [hover]);

  const toScene = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SCENE_W, y: ((e.clientY - r.top) / r.height) * SCENE_H };
  };

  const hit = (x: number, y: number) => {
    const slots = [...p.layout].sort((a, b) => b.y + b.h - (a.y + a.h)); // front-most first
    for (const s of slots) {
      const x1 = (s.x + s.w) * SCENE_W;
      const y1 = (s.y + s.h) * SCENE_H;
      if (x >= x1 - 22 && x <= x1 + 4 && y >= y1 - 22 && y <= y1 + 4) return { id: s.participantId, kind: 'resize' as const };
      if (x >= s.x * SCENE_W && x <= x1 && y >= s.y * SCENE_H && y <= y1) return { id: s.participantId, kind: 'move' as const };
    }
    return null;
  };

  const onDown = (e: React.PointerEvent) => {
    const { x, y } = toScene(e);
    if (p.mode === 'layout') {
      const h = hit(x, y);
      if (!h) return;
      drag.current = { kind: h.kind, id: h.id, startX: x, startY: y, orig: p.layout };
    } else if (p.mode === 'region') {
      drag.current = { kind: 'region', startX: x, startY: y };
      p.onRegion?.(null);
    } else return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    const { x, y } = toScene(e);
    const d = drag.current;
    if (!d) {
      if (p.mode === 'layout') setHover(hit(x, y)?.id ?? null);
      return;
    }
    if (d.kind === 'region') {
      const rx = Math.max(0, Math.min(d.startX, x));
      const ry = Math.max(0, Math.min(d.startY, y));
      const rw = Math.min(SCENE_W, Math.max(d.startX, x)) - rx;
      const rh = Math.min(SCENE_H, Math.max(d.startY, y)) - ry;
      p.onRegion?.({ x: rx, y: ry, w: rw, h: rh });
      return;
    }
    const dx = (x - d.startX) / SCENE_W;
    const dy = (y - d.startY) / SCENE_H;
    const next = d.orig.map((s) => {
      if (s.participantId !== d.id) return s;
      if (d.kind === 'move') return { ...s, x: s.x + dx, y: s.y + dy };
      const h = Math.max(0.1, s.h + dy);
      return { ...s, h, y: s.y, w: s.w * (h / s.h) };
    });
    p.onLayoutDraft?.(next);
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'region') {
      const r = live.current.region;
      if (r && (r.w < 24 || r.h < 24)) p.onRegion?.(null);
      return;
    }
    p.onLayoutCommit?.(live.current.layout);
  };

  return (
    <div className={`scene mode-${p.mode}`}>
      <canvas
        ref={ref}
        width={SCENE_W}
        height={SCENE_H}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setHover(null)}
      />
      <div className="scene-label">{p.label}</div>
    </div>
  );
}
