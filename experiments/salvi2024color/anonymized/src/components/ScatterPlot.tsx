import { useMemo, useRef, useState } from 'react';
import type { Bounds, DatasetSpec, Table } from '../engine/types';
import { extent, numericValues } from '../engine/stats';
import { normBounds } from '../engine/constraints';

export const PALETTE = ['#3b6fd8', '#e07b39', '#2f9e74', '#c04a8a', '#8a6fd1', '#b5a22c', '#4aa3c0', '#7a7a7a'];

interface Props {
  table: Table;
  spec: DatasetSpec;
  width?: number;
  height?: number;
  compact?: boolean;
  /** brush mode: drag a rectangle → onBrush */
  onBrush?: (b: Bounds) => void;
  /** drag mode: drag a point → onDragPoint */
  onDragPoint?: (row: number, x: number, y: number) => void;
  region?: Bounds | null;
  highlightRows?: Set<number>;
}

function domain(table: Table, spec: DatasetSpec, column: string): [number, number] {
  const col = spec.columns.find((c) => c.name === column);
  if (col && col.type === 'numeric' && col.max > col.min) return [col.min, col.max];
  return extent(numericValues(table, column));
}

function ticks([a, b]: [number, number], n = 5): number[] {
  const step = (b - a) / n;
  const mag = 10 ** Math.floor(Math.log10(step || 1));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= step) ?? step;
  const out: number[] = [];
  for (let v = Math.ceil(a / nice) * nice; v <= b + 1e-9; v += nice) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** Visual artifacts r4, r6 items, r8 and r10 items: a scatter plot of the spec's plot axes. */
export function ScatterPlot({ table, spec, width = 520, height = 380, compact, onBrush, onDragPoint, region, highlightRows }: Props) {
  const { x, y, color } = spec.plot;
  const m = compact ? { l: 6, r: 6, t: 6, b: 6 } : { l: 48, r: 14, t: 12, b: 40 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const xd = useMemo(() => domain(table, spec, x), [table, spec, x]);
  const yd = useMemo(() => domain(table, spec, y), [table, spec, y]);
  const sx = (v: number) => m.l + ((v - xd[0]) / (xd[1] - xd[0])) * iw;
  const sy = (v: number) => m.t + ih - ((v - yd[0]) / (yd[1] - yd[0])) * ih;
  const ix = (px: number) => xd[0] + ((px - m.l) / iw) * (xd[1] - xd[0]);
  const iy = (py: number) => yd[0] + ((m.t + ih - py) / ih) * (yd[1] - yd[0]);

  const colorCol = color ? spec.columns.find((c) => c.name === color) : undefined;
  const cats = colorCol?.type === 'categorical' ? colorCol.categories : [];
  const colorOf = (v: unknown) => {
    const i = cats.indexOf(String(v));
    return i >= 0 ? PALETTE[i % PALETTE.length] : PALETTE[0];
  };

  const svgRef = useRef<SVGSVGElement>(null);
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [drag, setDrag] = useState<{ row: number; px: number; py: number } | null>(null);

  const local = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { px: ((e.clientX - r.left) / r.width) * width, py: ((e.clientY - r.top) / r.height) * height };
  };
  const clampPx = (px: number) => Math.min(m.l + iw, Math.max(m.l, px));
  const clampPy = (py: number) => Math.min(m.t + ih, Math.max(m.t, py));

  const onDown = (e: React.PointerEvent) => {
    if (!onBrush) return;
    const { px, py } = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setBrush({ x0: clampPx(px), y0: clampPy(py), x1: clampPx(px), y1: clampPy(py) });
  };
  const onMove = (e: React.PointerEvent) => {
    const { px, py } = local(e);
    if (brush) setBrush({ ...brush, x1: clampPx(px), y1: clampPy(py) });
    if (drag) setDrag({ ...drag, px: clampPx(px), py: clampPy(py) });
  };
  const onUp = () => {
    if (brush && onBrush && Math.abs(brush.x1 - brush.x0) > 4 && Math.abs(brush.y1 - brush.y0) > 4) {
      onBrush(normBounds({ x0: ix(brush.x0), x1: ix(brush.x1), y0: iy(brush.y0), y1: iy(brush.y1) }));
    }
    if (drag && onDragPoint) onDragPoint(drag.row, ix(drag.px), iy(drag.py));
    setBrush(null);
    setDrag(null);
  };

  const r = compact ? 1.6 : 3;
  const rb = region ? normBounds(region) : null;
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      style={{ maxWidth: width, touchAction: 'none', cursor: onBrush ? 'crosshair' : undefined, userSelect: 'none' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
      role="img"
      aria-label={`Scatter plot of ${y} against ${x}`}
    >
      <rect x={m.l} y={m.t} width={iw} height={ih} fill="#fafbfc" stroke="#d9dde3" />
      {!compact && (
        <g fontSize={11} fill="#555">
          {ticks(xd).map((t) => (
            <g key={`x${t}`}>
              <line x1={sx(t)} x2={sx(t)} y1={m.t} y2={m.t + ih} stroke="#eceff3" />
              <text x={sx(t)} y={m.t + ih + 15} textAnchor="middle">{t}</text>
            </g>
          ))}
          {ticks(yd).map((t) => (
            <g key={`y${t}`}>
              <line x1={m.l} x2={m.l + iw} y1={sy(t)} y2={sy(t)} stroke="#eceff3" />
              <text x={m.l - 6} y={sy(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          <text x={m.l + iw / 2} y={height - 6} textAnchor="middle" fontWeight={600}>{x}</text>
          <text transform={`translate(12 ${m.t + ih / 2}) rotate(-90)`} textAnchor="middle" fontWeight={600}>{y}</text>
        </g>
      )}
      {rb && (
        <rect
          x={sx(rb.x0)}
          y={sy(rb.y1)}
          width={Math.max(0, sx(rb.x1) - sx(rb.x0))}
          height={Math.max(0, sy(rb.y0) - sy(rb.y1))}
          fill="rgba(59,111,216,0.08)"
          stroke="#3b6fd8"
          strokeDasharray="4 3"
        />
      )}
      <g>
        {table.rows.map((row, i) => {
          const vx = Number(row[x]);
          const vy = Number(row[y]);
          if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
          const dragging = drag?.row === i;
          const hl = highlightRows?.has(i);
          return (
            <circle
              key={i}
              cx={dragging ? drag.px : sx(vx)}
              cy={dragging ? drag.py : sy(vy)}
              r={dragging || hl ? r + 2 : r}
              fill={colorOf(row[color ?? ''])}
              fillOpacity={compact ? 0.7 : 0.65}
              stroke={hl ? '#111' : 'none'}
              style={{ cursor: onDragPoint ? 'grab' : undefined }}
              onPointerDown={
                onDragPoint
                  ? (e) => {
                      e.stopPropagation();
                      (e.target as Element).setPointerCapture?.(e.pointerId);
                      const p = local(e);
                      setDrag({ row: i, px: p.px, py: p.py });
                    }
                  : undefined
              }
            >
              {!compact && <title>{`row ${i + 1}: ${x}=${row[x]}, ${y}=${row[y]}${color ? `, ${color}=${row[color]}` : ''}`}</title>}
            </circle>
          );
        })}
      </g>
      {brush && (
        <rect
          x={Math.min(brush.x0, brush.x1)}
          y={Math.min(brush.y0, brush.y1)}
          width={Math.abs(brush.x1 - brush.x0)}
          height={Math.abs(brush.y1 - brush.y0)}
          fill="rgba(59,111,216,0.12)"
          stroke="#3b6fd8"
        />
      )}
    </svg>
  );
}

export function Legend({ spec }: { spec: DatasetSpec }) {
  const col = spec.plot.color ? spec.columns.find((c) => c.name === spec.plot.color) : undefined;
  if (!col || col.type !== 'categorical') return null;
  return (
    <div className="legend">
      <span className="muted">{col.name}:</span>
      {col.categories.map((c, i) => (
        <span key={c} className="legend-item">
          <span className="swatch" style={{ background: PALETTE[i % PALETTE.length] }} />
          {c}
        </span>
      ))}
    </div>
  );
}
