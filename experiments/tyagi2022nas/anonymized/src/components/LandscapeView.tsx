/**
 * P3 [tool compose] r16 + r14 + r8 → r17 (scatter of graphs, coloured by SHD to r3_2, with the r8 distribution beside it),
 * P3 [human select] → r18 (click a point), P4 [human select] → r20 (drag a rectangle).
 */
import { MouseEvent, useRef, useState } from 'react';
import { Rect } from '../lib/process4';

interface Props {
  positions: [number, number][];
  shd: number[];
  picked: number | null;
  brushed: number[];
  brush: Rect | null;
  onPick: (i: number) => void;
  onBrush: (r: Rect | null) => void;
  size?: number;
}

const shdColors = ['#1f4e79', '#2f6fa8', '#4f93c9', '#7fb5dc', '#b2d3ea', '#dce9f3'];

export function LandscapeView({ positions, shd, picked, brushed, brush, onPick, onBrush, size = 440 }: Props) {
  const pad = 16;
  const xs = positions.map((p) => p[0]);
  const ys = positions.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = (v: number) => pad + ((size - 2 * pad) * (v - x0)) / (x1 - x0 || 1);
  const sy = (v: number) => size - pad - ((size - 2 * pad) * (v - y0)) / (y1 - y0 || 1);
  const ix = (px: number) => x0 + ((px - pad) * (x1 - x0 || 1)) / (size - 2 * pad);
  const iy = (py: number) => y0 + ((size - pad - py) * (y1 - y0 || 1)) / (size - 2 * pad);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ sx: number; sy: number; ex: number; ey: number } | null>(null);
  const local = (e: MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const brushedSet = new Set(brushed);
  const maxShd = Math.max(1, ...shd);
  const color = (d: number) => shdColors[Math.min(shdColors.length - 1, Math.round(((shdColors.length - 1) * d) / maxShd))];

  const up = (e: MouseEvent) => {
    if (!drag) return;
    const [ex, ey] = local(e);
    setDrag(null);
    if (Math.hypot(ex - drag.sx, ey - drag.sy) < 5) {
      // click: nearest point within 10px
      let best = -1;
      let bd = 10;
      positions.forEach((p, i) => {
        const d = Math.hypot(sx(p[0]) - ex, sy(p[1]) - ey);
        if (d < bd) [best, bd] = [i, d];
      });
      if (best >= 0) onPick(best);
      else onBrush(null);
      return;
    }
    onBrush({ x0: ix(drag.sx), y0: iy(drag.sy), x1: ix(ex), y1: iy(ey) });
  };

  const order = positions.map((_, i) => i).sort((a, b) => shd[b] - shd[a]);
  return (
    <div className="landscape">
      <svg
        ref={svgRef}
        width={size}
        height={size}
        className="landscape-svg"
        onMouseDown={(e) => { const [x, y] = local(e); setDrag({ sx: x, sy: y, ex: x, ey: y }); }}
        onMouseMove={(e) => { if (drag) { const [x, y] = local(e); setDrag({ ...drag, ex: x, ey: y }); } }}
        onMouseUp={up}
        onMouseLeave={() => setDrag(null)}
      >
        <rect width={size} height={size} className="bg" />
        {brush && !drag && (
          <rect className="brush" x={Math.min(sx(brush.x0), sx(brush.x1))} y={Math.min(sy(brush.y0), sy(brush.y1))} width={Math.abs(sx(brush.x1) - sx(brush.x0))} height={Math.abs(sy(brush.y1) - sy(brush.y0))} />
        )}
        {order.map((i) => (
          <circle
            key={i}
            cx={sx(positions[i][0])}
            cy={sy(positions[i][1])}
            r={i === 0 ? 7 : i === picked ? 6 : 4}
            fill={i === 0 ? '#e07b00' : color(shd[i])}
            className={`pt ${i === picked ? 'picked' : ''} ${brushedSet.has(i) ? 'brushed' : ''}`}
          >
            <title>{i === 0 ? 'Your graph (r3_2)' : `Graph #${i}, SHD ${shd[i]} from your graph`}</title>
          </circle>
        ))}
        {drag && <rect className="brush live" x={Math.min(drag.sx, drag.ex)} y={Math.min(drag.sy, drag.ey)} width={Math.abs(drag.ex - drag.sx)} height={Math.abs(drag.ey - drag.sy)} />}
      </svg>
      <div className="legend-row">
        <span><i className="dot" style={{ background: '#e07b00' }} /> your graph</span>
        <span>SHD to your graph: </span>
        {shdColors.map((c, k) => (
          <span key={c}><i className="dot" style={{ background: c }} />{Math.round((k * maxShd) / (shdColors.length - 1))}</span>
        ))}
      </div>
    </div>
  );
}
