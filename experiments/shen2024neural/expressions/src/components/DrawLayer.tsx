// Freehand drawing surface in 0..1 coordinates. Used by the sketch pad (P1), overlay sketch (P5) and semantic map (P16).
import { useEffect, useRef } from 'react';
import type { Pt } from '../state/types';

export interface DrawStroke { id: string; points: Pt[]; color: string; width: number; dim?: boolean }

interface Props {
  strokes: DrawStroke[];
  mode: 'draw' | 'select';
  color: string;
  width: number; // px at 512
  selection?: string[];
  onStroke?: (points: Pt[]) => void;
  onToggleSelect?: (id: string | null, additive: boolean) => void;
  background?: string;
  alpha?: number;
  className?: string;
}

export function DrawLayer({ strokes, mode, color, width, selection = [], onStroke, onToggleSelect, background, alpha = 1, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const current = useRef<Pt[] | null>(null);

  const redraw = () => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height); }
    const sx = c.width, sy = c.height, scale = c.width / 512;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.globalAlpha = alpha;
    const draw = (pts: Pt[], col: string, w: number) => {
      g.strokeStyle = col; g.lineWidth = w * scale;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x * sx, y * sy) : g.moveTo(x * sx, y * sy)));
      if (pts.length === 1) g.lineTo(pts[0][0] * sx + 0.1, pts[0][1] * sy);
      g.stroke();
    };
    for (const s of strokes) {
      if (selection.includes(s.id)) {
        g.globalAlpha = 0.35 * alpha;
        draw(s.points, '#2f6fed', s.width + 10);
        g.globalAlpha = alpha;
      }
      g.globalAlpha = s.dim ? 0.3 * alpha : alpha;
      draw(s.points, s.color, s.width);
      g.globalAlpha = alpha;
    }
    if (current.current) draw(current.current, color, width);
  };

  useEffect(redraw);
  useEffect(() => {
    const ro = new ResizeObserver(redraw);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  });

  const pos = (e: React.PointerEvent): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };

  const hit = (p: Pt): string | null => {
    let best: string | null = null, bestD = 0.025;
    for (const s of strokes) {
      for (let i = 0; i < s.points.length; i++) {
        const a = s.points[i], b = s.points[i + 1] ?? a;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
        const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
        if (d < bestD) { bestD = d; best = s.id; }
      }
    }
    return best;
  };

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ touchAction: 'none', cursor: mode === 'draw' ? 'crosshair' : 'pointer' }}
      onPointerDown={(e) => {
        if (mode === 'select') { onToggleSelect?.(hit(pos(e)), e.shiftKey || e.metaKey); return; }
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        current.current = [pos(e)];
        redraw();
      }}
      onPointerMove={(e) => {
        if (!current.current) return;
        const p = pos(e);
        const last = current.current[current.current.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.003) { current.current.push(p); redraw(); }
      }}
      onPointerUp={() => {
        const pts = current.current;
        current.current = null;
        if (pts && pts.length) onStroke?.(pts);
        redraw();
      }}
    />
  );
}
