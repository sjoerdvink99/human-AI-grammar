// Small SVG chart primitives used by the tool translate steps.
import { useRef, useState } from "react";
import { scaleLinear, scaleTime } from "d3-scale";
import { line } from "d3-shape";
import type { Point, TimeRange } from "../lib/tools.ts";

export const PALETTE = ["#2f6fdf", "#e0702e", "#1c9a6c", "#b8458c", "#8a6a1f", "#5a55c9", "#c23b3b", "#3a8fa8", "#7a8f22", "#9b5a3a", "#64748b", "#d4a017"];

const fmtDate = (t: number) => new Date(t).toISOString().slice(0, 10);
export const fmt = (v: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(Math.abs(v) < 10 ? 2 : 1));

export interface Series {
  key: string;
  label: string;
  points: Point[];
  color?: string;
}

interface LineChartProps {
  series: Series[];
  width?: number;
  height?: number;
  unit?: string;
  /** Enables drag-to-brush along x; reports the selected time range (r16). */
  onBrush?: (r: TimeRange | null) => void;
  brush?: TimeRange | null;
  threshold?: number | null;
  yDomain?: [number, number];
  xDomain?: [number, number];
  compact?: boolean;
  showLegend?: boolean;
}

export function LineChart({
  series,
  width = 640,
  height = 220,
  unit,
  onBrush,
  brush,
  threshold,
  yDomain,
  xDomain,
  compact,
  showLegend,
}: LineChartProps) {
  const m = compact ? { l: 30, r: 6, t: 6, b: 16 } : { l: 48, r: 12, t: 10, b: 24 };
  const all = series.flatMap((s) => s.points);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  if (!all.length) return <div className="empty">No data in this selection.</div>;
  const tx = xDomain ?? [Math.min(...all.map((p) => p.t)), Math.max(...all.map((p) => p.t))];
  let ty = yDomain ?? [Math.min(...all.map((p) => p.value)), Math.max(...all.map((p) => p.value))];
  if (threshold != null && !yDomain) ty = [Math.min(ty[0], threshold), Math.max(ty[1], threshold)];
  const x = scaleTime().domain(tx).range([m.l, width - m.r]);
  const y = scaleLinear().domain(ty).nice().range([height - m.b, m.t]);
  const path = line<Point>()
    .x((p) => x(p.t))
    .y((p) => y(p.value));

  const toT = (clientX: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * width;
    return x.invert(Math.max(m.l, Math.min(width - m.r, px))).getTime();
  };
  const handlers = onBrush
    ? {
        onMouseDown: (e: React.MouseEvent) => setDrag([toT(e.clientX), toT(e.clientX)]),
        onMouseMove: (e: React.MouseEvent) => drag && setDrag([drag[0], toT(e.clientX)]),
        onMouseUp: () => {
          if (!drag) return;
          const r: TimeRange = [Math.min(...drag), Math.max(...drag)];
          setDrag(null);
          onBrush(r[1] - r[0] < 2 * 86400000 ? null : r);
        },
        onMouseLeave: () => setDrag(null),
      }
    : {};
  const shown = drag ? ([Math.min(...drag), Math.max(...drag)] as TimeRange) : brush;

  return (
    <div className="chart">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        className={onBrush ? "brushable" : undefined}
        {...handlers}
      >
        {y.ticks(compact ? 3 : 5).map((v) => (
          <g key={v}>
            <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={m.l - 4} y={y(v)} className="tick" textAnchor="end" dominantBaseline="middle">
              {fmt(v)}
            </text>
          </g>
        ))}
        {!compact &&
          x.ticks(6).map((d) => (
            <text key={+d} x={x(d)} y={height - 6} className="tick" textAnchor="middle">
              {d.toISOString().slice(0, 7)}
            </text>
          ))}
        {shown && (
          <rect
            x={x(shown[0])}
            y={m.t}
            width={Math.max(1, x(shown[1]) - x(shown[0]))}
            height={height - m.t - m.b}
            className="brush"
          />
        )}
        {series.map((s, i) => (
          <path key={s.key} d={path(s.points) ?? ""} fill="none" stroke={s.color ?? PALETTE[i % PALETTE.length]} strokeWidth={compact ? 1 : 1.4} />
        ))}
        {threshold != null && (
          <g>
            <line x1={m.l} x2={width - m.r} y1={y(threshold)} y2={y(threshold)} className="threshold" />
            <text x={width - m.r} y={y(threshold) - 4} textAnchor="end" className="tick threshold-label">
              threshold {fmt(threshold)}
            </text>
          </g>
        )}
        {unit && !compact && (
          <text x={m.l} y={m.t + 2} className="tick unit" dominantBaseline="hanging" dx={4}>
            {unit}
          </text>
        )}
      </svg>
      {shown && onBrush && (
        <div className="hint">
          {fmtDate(shown[0])} → {fmtDate(shown[1])}
        </div>
      )}
      {showLegend && series.length > 1 && (
        <div className="legend">
          {series.map((s, i) => (
            <span key={s.key}>
              <i style={{ background: s.color ?? PALETTE[i % PALETTE.length] }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Histogram({
  bins,
  width = 320,
  height = 220,
  unit,
  threshold,
}: {
  bins: { x0: number; x1: number; count: number }[];
  width?: number;
  height?: number;
  unit?: string;
  threshold?: number | null;
}) {
  const m = { l: 40, r: 8, t: 10, b: 24 };
  if (!bins.length) return null;
  const x = scaleLinear().domain([bins[0].x0, bins[bins.length - 1].x1]).range([m.l, width - m.r]);
  const y = scaleLinear().domain([0, Math.max(...bins.map((b) => b.count))]).nice().range([height - m.b, m.t]);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%">
      {y.ticks(4).map((v) => (
        <g key={v}>
          <line x1={m.l} x2={width - m.r} y1={y(v)} y2={y(v)} className="grid" />
          <text x={m.l - 4} y={y(v)} className="tick" textAnchor="end" dominantBaseline="middle">
            {v}
          </text>
        </g>
      ))}
      {bins.map((b, i) => (
        <rect
          key={i}
          x={x(b.x0) + 0.5}
          width={Math.max(0, x(b.x1) - x(b.x0) - 1)}
          y={y(b.count)}
          height={height - m.b - y(b.count)}
          className={threshold != null && b.x0 >= threshold ? "bar over" : "bar"}
        />
      ))}
      {x.ticks(5).map((v) => (
        <text key={v} x={x(v)} y={height - 6} className="tick" textAnchor="middle">
          {fmt(v)}
        </text>
      ))}
      {unit && (
        <text x={width - m.r} y={m.t} className="tick unit" textAnchor="end" dominantBaseline="hanging">
          {unit}
        </text>
      )}
    </svg>
  );
}

export function BarChart({ bars, width = 640, unit }: { bars: { label: string; value: number }[]; width?: number; unit?: string }) {
  const rowH = 22;
  const lw = 150;
  const height = bars.length * rowH + 10;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const x = scaleLinear().domain([0, max]).range([0, width - lw - 50]);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%">
      {bars.map((b, i) => (
        <g key={b.label} transform={`translate(0, ${i * rowH + 5})`}>
          <text x={lw - 6} y={rowH / 2} className="tick" textAnchor="end" dominantBaseline="middle">
            {b.label}
          </text>
          <rect x={lw} y={3} height={rowH - 6} width={x(b.value)} className="bar over" />
          <text x={lw + x(b.value) + 4} y={rowH / 2} className="tick" dominantBaseline="middle">
            {b.value}
            {unit ? ` ${unit}` : ""}
          </text>
        </g>
      ))}
    </svg>
  );
}
