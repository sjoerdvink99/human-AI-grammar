// r8 (artifact visual) built from r6 positions + r7 encoding; supports r9 selection by click and brush.
import { useRef, useState } from 'react';
import type { Point } from '../../shared/types.ts';

export interface ScatterDatum extends Point {
  color: string;
  size: number;
  label: string;
  title: string;
}

const W = 560;
const H = 420;
const PAD = 30;

export function Scatter({ data, selected, showLabels, onSelect }: { data: ScatterDatum[]; selected: string[]; showLabels: boolean; onSelect: (ids: string[], additive: boolean) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const xs = data.map((d) => d.x);
  const ys = data.map((d) => d.y);
  const [xmin, xmax] = [Math.min(...xs), Math.max(...xs)];
  const [ymin, ymax] = [Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => PAD + ((x - xmin) / (xmax - xmin || 1)) * (W - 2 * PAD);
  const sy = (y: number) => PAD + ((y - ymin) / (ymax - ymin || 1)) * (H - 2 * PAD);
  const local = (e: React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className="chart scatter"
      onMouseDown={(e) => {
        const p = local(e);
        setBrush({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onMouseMove={(e) => brush && setBrush({ ...brush, ...((p) => ({ x1: p.x, y1: p.y }))(local(e)) })}
      onMouseUp={(e) => {
        if (!brush) return;
        const [x0, x1] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
        const [y0, y1] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
        setBrush(null);
        if (x1 - x0 < 4 && y1 - y0 < 4) {
          const hit = data.find((d) => Math.hypot(sx(d.x) - brush.x0, sy(d.y) - brush.y0) <= d.size + 4);
          if (hit) onSelect([hit.id], e.shiftKey || e.metaKey);
          else if (!e.shiftKey) onSelect([], false);
          return;
        }
        onSelect(
          data.filter((d) => sx(d.x) >= x0 && sx(d.x) <= x1 && sy(d.y) >= y0 && sy(d.y) <= y1).map((d) => d.id),
          e.shiftKey || e.metaKey,
        );
      }}
    >
      <rect x={0} y={0} width={W} height={H} fill="transparent" />
      {data.map((d) => {
        const sel = selected.includes(d.id);
        return (
          <g key={d.id} transform={`translate(${sx(d.x)},${sy(d.y)})`} style={{ cursor: 'pointer' }}>
            <circle r={d.size} fill={d.color} stroke={sel ? '#111' : '#fff'} strokeWidth={sel ? 2.5 : 1} opacity={selected.length && !sel ? 0.45 : 1}>
              <title>{d.title}</title>
            </circle>
            {(showLabels || sel) && (
              <text x={d.size + 3} y={4} className="pt-label">
                {d.label}
              </text>
            )}
          </g>
        );
      })}
      {brush && <rect x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)} height={Math.abs(brush.y1 - brush.y0)} className="brush" />}
    </svg>
  );
}

const SEQ = ['#dbe7f5', '#a9c6e8', '#6f9fd6', '#3a73bd', '#1d4f91'];
export const CAT = ['#2a6fdb', '#e8833a', '#3aa676', '#c94f7c', '#8a63d2', '#b5a33a', '#4fb3c9', '#7a7a7a'];

export function seqColor(t: number) {
  const i = Math.max(0, Math.min(SEQ.length - 1, Math.round(t * (SEQ.length - 1))));
  return SEQ[i];
}
