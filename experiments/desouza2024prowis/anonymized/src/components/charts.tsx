// Small SVG chart primitives used by the chart collections (r12*, r28*, r32*).
import { useRef, useState } from 'react';

export const PALETTE = ['#2a6fdb', '#e8743b', '#19a979', '#945ecf', '#ed4a7b', '#13a4b4', '#bf9a19', '#6c8893'];
export const colorFor = (i: number) => PALETTE[i % PALETTE.length];

const M = { l: 48, r: 12, t: 10, b: 30 };

function ticks(lo: number, hi: number, n = 4): number[] {
  if (hi <= lo) return [lo];
  const step = niceStep((hi - lo) / n);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
export const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));

export interface Series {
  id: string;
  label?: string;
  values: number[];
  color: string;
  width?: number;
  opacity?: number;
  dashed?: boolean;
}
export interface Band {
  id: string;
  lo: number[];
  hi: number[];
  color: string;
}

interface LineProps {
  title: string;
  xLabel: string;
  yLabel: string;
  series: Series[];
  bands?: Band[];
  width?: number;
  height?: number;
  xScale?: number; // multiply index to get x value (e.g. saveEvery)
  cursor?: number | null; // r13 time selection
  brush?: [number, number] | null; // r29 time range
  onCursor?: (x: number) => void;
  onBrush?: (r: [number, number] | null) => void;
  legend?: boolean;
}

/** Line chart with optional bands; click sets a cursor, drag sets a brush (in x units). */
export function LineChart({ title, xLabel, yLabel, series, bands = [], width = 420, height = 220, xScale = 1, cursor, brush, onCursor, onBrush, legend }: LineProps) {
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const n = Math.max(1, ...series.map((s) => s.values.length), ...bands.map((b) => b.hi.length));
  const xMax = (n - 1) * xScale;
  const all = [...series.flatMap((s) => s.values), ...bands.flatMap((b) => [...b.lo, ...b.hi])].filter(Number.isFinite);
  const yMin = Math.min(0, ...all);
  const yMax = Math.max(1e-9, ...all) * 1.05;
  const W = width - M.l - M.r;
  const H = height - M.t - M.b;
  const sx = (x: number) => M.l + (xMax > 0 ? (x / xMax) * W : 0);
  const sy = (y: number) => M.t + H - ((y - yMin) / (yMax - yMin)) * H;
  const path = (v: number[]) => v.map((y, i) => `${i ? 'L' : 'M'}${sx(i * xScale).toFixed(1)},${sy(y).toFixed(1)}`).join('');
  const area = (lo: number[], hi: number[]) =>
    `${path(hi)}L${lo
      .map((y, i) => [sx(i * xScale), sy(y)] as const)
      .reverse()
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join('L')}Z`;
  const toX = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * width;
    return Math.max(0, Math.min(xMax, ((px - M.l) / W) * xMax));
  };
  const interactive = !!(onCursor || onBrush);
  const shownBrush = drag ?? brush;

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ maxWidth: width, cursor: interactive ? 'crosshair' : 'default', touchAction: 'none' }}
        onPointerDown={(e) => {
          if (!interactive) return;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const x = toX(e);
          setDrag([x, x]);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          if (!onBrush) onCursor?.(Math.round(toX(e))); // scrub
          else setDrag([drag[0], toX(e)]);
        }}
        onPointerUp={(e) => {
          if (!drag) return;
          const x = toX(e);
          const [a, b] = [Math.min(drag[0], x), Math.max(drag[0], x)];
          setDrag(null);
          if (!onBrush || b - a < xMax * 0.02) {
            onCursor?.(Math.round(x));
            onBrush?.(null);
          } else onBrush?.([Math.round(a), Math.round(b)]);
        }}
      >
        {ticks(yMin, yMax).map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + W} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={M.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">
              {fmt(v)}
            </text>
          </g>
        ))}
        {ticks(0, xMax, 6).map((v) => (
          <text key={v} x={sx(v)} y={M.t + H + 16} textAnchor="middle" className="tick">
            {v}
          </text>
        ))}
        <text x={M.l + W / 2} y={height - 2} textAnchor="middle" className="axis-label">
          {xLabel}
        </text>
        <text x={12} y={M.t + H / 2} textAnchor="middle" className="axis-label" transform={`rotate(-90 12 ${M.t + H / 2})`}>
          {yLabel}
        </text>
        {shownBrush && (
          <rect x={sx(Math.min(...shownBrush))} y={M.t} width={Math.abs(sx(shownBrush[1]) - sx(shownBrush[0]))} height={H} className="brush" />
        )}
        {bands.map((b) => (
          <path key={b.id} d={area(b.lo, b.hi)} fill={b.color} fillOpacity={0.18} stroke="none" />
        ))}
        {series.map((s) => (
          <path
            key={s.id}
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.width ?? 1.5}
            strokeOpacity={s.opacity ?? 1}
            strokeDasharray={s.dashed ? '4 3' : undefined}
          >
            {s.label && <title>{s.label}</title>}
          </path>
        ))}
        {cursor != null && <line x1={sx(cursor)} x2={sx(cursor)} y1={M.t} y2={M.t + H} className="cursor" />}
        <line x1={M.l} x2={M.l} y1={M.t} y2={M.t + H} className="axis" />
        <line x1={M.l} x2={M.l + W} y1={M.t + H} y2={M.t + H} className="axis" />
      </svg>
      {legend && (
        <div className="legend">
          {series
            .filter((s) => s.label)
            .map((s) => (
              <span key={s.id}>
                <i style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
        </div>
      )}
    </figure>
  );
}

/** Histogram of values; optional highlighted value. */
export function Histogram({ title, xLabel, values, bins = 12, width = 340, height = 200, color = PALETTE[0] }: { title: string; xLabel: string; values: number[]; bins?: number; width?: number; height?: number; color?: string }) {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const counts = new Array(bins).fill(0);
  values.forEach((v) => counts[Math.min(bins - 1, Math.floor(((v - lo) / span) * bins))]++);
  const W = width - M.l - M.r;
  const H = height - M.t - M.b;
  const cMax = Math.max(1, ...counts);
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ maxWidth: width }}>
        {counts.map((c, i) => (
          <rect key={i} x={M.l + (i / bins) * W + 1} width={W / bins - 2} y={M.t + H - (c / cMax) * H} height={(c / cMax) * H} fill={color} rx={2}>
            <title>{`${fmt(lo + (i / bins) * span)} – ${fmt(lo + ((i + 1) / bins) * span)}: ${c}`}</title>
          </rect>
        ))}
        {ticks(0, cMax, 3).filter(Number.isInteger).map((v) => (
          <text key={v} x={M.l - 6} y={M.t + H - (v / cMax) * H + 4} textAnchor="end" className="tick">
            {v}
          </text>
        ))}
        <text x={M.l} y={M.t + H + 16} className="tick">
          {fmt(lo)}
        </text>
        <text x={M.l + W} y={M.t + H + 16} textAnchor="end" className="tick">
          {fmt(hi)}
        </text>
        <text x={M.l + W / 2} y={height - 2} textAnchor="middle" className="axis-label">
          {xLabel}
        </text>
        <line x1={M.l} x2={M.l + W} y1={M.t + H} y2={M.t + H} className="axis" />
      </svg>
    </figure>
  );
}

/** Horizontal bar chart. */
export function BarChart({ title, items, width = 340, unit = '' }: { title: string; items: { label: string; value: number; color: string }[]; width?: number; unit?: string }) {
  const row = 24;
  const lw = 130;
  const vMax = Math.max(1e-9, ...items.map((i) => i.value));
  const W = width - lw - 60;
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${width} ${items.length * row + 8}`} width="100%" style={{ maxWidth: width }}>
        {items.map((it, i) => (
          <g key={it.label} transform={`translate(0 ${i * row + 4})`}>
            <text x={lw - 6} y={15} textAnchor="end" className="tick">
              {it.label.length > 20 ? it.label.slice(0, 19) + '…' : it.label}
            </text>
            <rect x={lw} y={3} height={row - 8} width={(it.value / vMax) * W} fill={it.color} rx={2} />
            <text x={lw + (it.value / vMax) * W + 4} y={15} className="tick">
              {fmt(it.value)}
              {unit}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/** Dot plot: one column per group, one dot per value; vertical drag brushes a value range (r33). */
export function DotPlot({ title, yLabel, groups, threshold, brush, onBrush, width = 380, height = 240 }: {
  title: string;
  yLabel: string;
  groups: { label: string; color: string; points: { id: string; value: number }[] }[];
  threshold?: number;
  brush?: [number, number] | null;
  onBrush?: (r: [number, number] | null) => void;
  width?: number;
  height?: number;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const all = groups.flatMap((g) => g.points.map((p) => p.value)).concat(threshold ?? 0);
  const yMin = Math.min(0, ...all);
  const yMax = Math.max(1e-9, ...all) * 1.08;
  const W = width - M.l - M.r;
  const H = height - M.t - M.b;
  const sy = (y: number) => M.t + H - ((y - yMin) / (yMax - yMin)) * H;
  const toY = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const py = ((e.clientY - r.top) / r.height) * height;
    return yMin + ((M.t + H - py) / H) * (yMax - yMin);
  };
  const shown = drag ?? brush;
  const inBrush = (v: number) => !shown || (v >= Math.min(...shown) && v <= Math.max(...shown));
  const colW = W / Math.max(1, groups.length);
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <svg
        ref={ref}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ maxWidth: width, cursor: onBrush ? 'ns-resize' : 'default', touchAction: 'none' }}
        onPointerDown={(e) => {
          if (!onBrush) return;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const y = toY(e);
          setDrag([y, y]);
        }}
        onPointerMove={(e) => drag && setDrag([drag[0], toY(e)])}
        onPointerUp={(e) => {
          if (!drag) return;
          const y = toY(e);
          setDrag(null);
          const r: [number, number] = [Math.min(drag[0], y), Math.max(drag[0], y)];
          onBrush?.(r[1] - r[0] < (yMax - yMin) * 0.01 ? null : r);
        }}
      >
        {ticks(yMin, yMax).map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + W} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={M.l - 6} y={sy(v) + 4} textAnchor="end" className="tick">
              {fmt(v)}
            </text>
          </g>
        ))}
        {shown && <rect x={M.l} width={W} y={sy(Math.max(...shown))} height={Math.abs(sy(shown[0]) - sy(shown[1]))} className="brush" />}
        {threshold != null && <line x1={M.l} x2={M.l + W} y1={sy(threshold)} y2={sy(threshold)} className="threshold" />}
        {groups.map((g, gi) => (
          <g key={g.label}>
            {g.points.map((p, pi) => (
              <circle
                key={p.id}
                cx={M.l + colW * gi + colW / 2 + ((pi % 5) - 2) * 5}
                cy={sy(p.value)}
                r={4.5}
                fill={g.color}
                fillOpacity={inBrush(p.value) ? 0.9 : 0.15}
                stroke="#fff"
              >
                <title>{`${p.id}: ${fmt(p.value)}`}</title>
              </circle>
            ))}
            <text x={M.l + colW * gi + colW / 2} y={M.t + H + 16} textAnchor="middle" className="tick">
              {g.label.length > 18 ? g.label.slice(0, 17) + '…' : g.label}
            </text>
          </g>
        ))}
        <text x={12} y={M.t + H / 2} textAnchor="middle" className="axis-label" transform={`rotate(-90 12 ${M.t + H / 2})`}>
          {yLabel}
        </text>
        <line x1={M.l} x2={M.l} y1={M.t} y2={M.t + H} className="axis" />
        <line x1={M.l} x2={M.l + W} y1={M.t + H} y2={M.t + H} className="axis" />
      </svg>
    </figure>
  );
}
