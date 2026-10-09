import { useEffect, useRef } from 'react';
import type { RGB } from '../color/convert';

interface Props {
  colors: RGB[];
  height?: number;
  /** spatial selection: called with t in [0,1] */
  onPick?: (t: number) => void;
  markers?: { t: number; color?: string; active?: boolean; title?: string }[];
  clipped?: boolean[];
  title?: string;
}

/** Draws a colormap (artifact visual) as a horizontal gradient bar. */
export function ColormapBar({ colors, height = 36, onPick, markers = [], clipped, title }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const w = c.width;
    ctx.clearRect(0, 0, w, c.height);
    colors.forEach((col, i) => {
      const x0 = Math.floor((i / colors.length) * w);
      const x1 = Math.ceil(((i + 1) / colors.length) * w);
      ctx.fillStyle = `rgb(${col.map((v) => Math.round(v * 255)).join(',')})`;
      ctx.fillRect(x0, 0, x1 - x0, c.height);
    });
    if (clipped) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      clipped.forEach((cl, i) => {
        if (cl) ctx.fillRect(Math.floor((i / clipped.length) * w), c.height - 3, Math.ceil(w / clipped.length), 3);
      });
    }
  }, [colors, clipped]);

  return (
    <div className="cmap-wrap" title={title}>
      <canvas
        ref={ref}
        width={512}
        height={height}
        className={onPick ? 'cmap clickable' : 'cmap'}
        style={{ height }}
        onClick={(e) => {
          if (!onPick) return;
          const r = e.currentTarget.getBoundingClientRect();
          onPick(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
        }}
      />
      {markers.map((m, i) => (
        <div
          key={i}
          className={'cmap-marker' + (m.active ? ' active' : '')}
          style={{ left: `${m.t * 100}%`, background: m.color }}
          title={m.title}
        />
      ))}
    </div>
  );
}
